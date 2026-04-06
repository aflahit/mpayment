const express = require('express');
const router = express.Router();
const { randomUUID } = require('crypto');
const store = require('../store');
const { rollOutcome, rollTimeoutResolution } = require('../probability');

const FAILURE_ERRORS = [
  'Insufficient funds',
  'Card declined',
  'Payment rejected by issuer',
  'Invalid payment method',
  'Transaction limit exceeded',
];

// These accounts always return a deterministic failure — useful for testing error handling.
const BLOCKED_ACCOUNTS = {
  '9000000001': 'Account frozen',
  '9000000002': 'Insufficient funds',
  '9000000003': 'Account closed',
};

function randomDelay(min, max) {
  return new Promise((resolve) => setTimeout(resolve, min + Math.random() * (max - min)));
}

function randomItem(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * POST /pay
 *
 * Body: {
 *   requestId: string,          — idempotency key
 *   accountNumber: string,      — recipient bank account number
 *   bankCode: string,           — SWIFT/BIC code, routing number, or bank name
 *   amount: number              — positive disbursement amount
 * }
 *
 * Possible outcomes (non-deterministic):
 *   SUCCESS  → { status: "SUCCESS", transactionId: string }
 *   FAILED   → { status: "FAILED", error: string }
 *   TIMEOUT  → connection held 15-30s, then 504. Payment may still succeed later.
 */
router.post('/', async (req, res) => {
  const { requestId, accountNumber, bankCode, amount } = req.body;

  // --- Validation ---
  if (!requestId || typeof requestId !== 'string' || requestId.trim() === '') {
    return res.status(400).json({ error: 'requestId is required and must be a non-empty string.' });
  }
  if (!accountNumber || typeof accountNumber !== 'string' || accountNumber.trim() === '') {
    return res.status(400).json({ error: 'accountNumber is required and must be a non-empty string.' });
  }
  if (!bankCode || typeof bankCode !== 'string' || bankCode.trim() === '') {
    return res.status(400).json({ error: 'bankCode is required and must be a non-empty string (SWIFT/BIC, routing number, or bank name).' });
  }
  if (amount === undefined || amount === null || typeof amount !== 'number' || amount <= 0) {
    return res.status(400).json({ error: 'amount is required and must be a positive number.' });
  }

  // --- Idempotency check ---
  const existing = store.get(requestId);
  if (existing) {
    // 70% chance: return cached result (appears idempotent)
    // 30% chance: fall through and reprocess (dangerous for candidates)
    if (Math.random() < 0.70) {
      if (existing.status === 'SUCCESS') {
        return res.json({ status: 'SUCCESS', transactionId: existing.transactionId });
      }
      if (existing.status === 'FAILED') {
        return res.json({ status: 'FAILED', error: existing.error });
      }
      // PENDING: request is still in flight or outcome unknown
      // Small delay to signal that something is happening, then return PENDING
      await randomDelay(500, 1500);
      return res.json({ status: 'PENDING' });
    }
    // Idempotency miss — reprocess. Increment counter so the interviewer can observe it.
    store.update(requestId, { reprocessCount: (existing.reprocessCount || 0) + 1 });
  }

  // --- Create or reset store entry as PENDING ---
  store.set(requestId, {
    requestId,
    accountNumber,
    bankCode,
    amount,
    status: 'PENDING',
    transactionId: null,
    error: null,
    createdAt: Date.now(),
    resolvedAt: null,
    reprocessCount: existing ? (existing.reprocessCount || 0) + 1 : 0,
  });

  // --- Blocked account check (deterministic failure) ---
  if (BLOCKED_ACCOUNTS[accountNumber]) {
    const error = BLOCKED_ACCOUNTS[accountNumber];
    await randomDelay(200, 600);
    store.update(requestId, { status: 'FAILED', error, resolvedAt: Date.now() });
    return res.json({ status: 'FAILED', error });
  }

  // --- Roll outcome ---
  const outcome = rollOutcome();

  if (outcome === 'success') {
    const transactionId = randomUUID();
    await randomDelay(200, 1200);
    store.update(requestId, {
      status: 'SUCCESS',
      transactionId,
      resolvedAt: Date.now(),
    });
    return res.json({ status: 'SUCCESS', transactionId });
  }

  if (outcome === 'failed') {
    const error = randomItem(FAILURE_ERRORS);
    await randomDelay(200, 1000);
    store.update(requestId, {
      status: 'FAILED',
      error,
      resolvedAt: Date.now(),
    });
    return res.json({ status: 'FAILED', error });
  }

  // --- TIMEOUT path ---
  // The connection will hang. The payment may still succeed in the background.
  // Candidates must poll /status to discover the eventual outcome.

  const holdMs = getEnvMs('TIMEOUT_HOLD_MS', 20000);
  const resolveMs = getEnvMs('TIMEOUT_RESOLVE_MS', 15000);

  // Add jitter: actual delays are between base and 2x base
  const holdDelay = holdMs + Math.random() * holdMs;
  const resolveDelay = resolveMs + Math.random() * resolveMs;

  // Background: eventually resolve the payment
  setTimeout(() => {
    const txn = store.get(requestId);
    if (txn && txn.status === 'PENDING') {
      const resolution = rollTimeoutResolution();
      if (resolution === 'success') {
        store.update(requestId, {
          status: 'SUCCESS',
          transactionId: randomUUID(),
          resolvedAt: Date.now(),
        });
      } else {
        store.update(requestId, {
          status: 'FAILED',
          error: 'Payment processing failed',
          resolvedAt: Date.now(),
        });
      }
    }
  }, resolveDelay);

  // Hold the connection until the client times out, then send 504
  await randomDelay(holdDelay, holdDelay); // exact delay with jitter already applied
  if (!res.headersSent) {
    return res.status(504).json({ error: 'Gateway Timeout' });
  }
});

function getEnvMs(key, defaultValue) {
  const val = parseInt(process.env[key], 10);
  return isNaN(val) ? defaultValue : val;
}

module.exports = router;
