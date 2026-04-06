/**
 * API test scenarios for the mock payment API.
 *
 * Run: node test/scenarios.js
 *
 * Requires the server to be running locally (default: http://localhost:3000).
 * Override with: BASE_URL=http://... node test/scenarios.js
 *
 * Note: the timeout scenario can take up to ~40s with default server settings.
 * Set TIMEOUT_HOLD_MS=2000 TIMEOUT_RESOLVE_MS=1000 on the server to speed it up.
 */

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';
const ADMIN_KEY = process.env.ADMIN_KEY || 'your-secret-key-here';

let passed = 0;
let failed = 0;

// ─── Helpers ─────────────────────────────────────────────────────────────────

function ok(name) {
  console.log(`  \x1b[32m✓\x1b[0m ${name}`);
  passed++;
}

function fail(name, reason) {
  console.log(`  \x1b[31m✗\x1b[0m ${name}`);
  console.log(`    \x1b[2m${reason}\x1b[0m`);
  failed++;
}

function section(name) {
  console.log(`\n\x1b[1m${name}\x1b[0m`);
}

function assert(condition, name, reason) {
  condition ? ok(name) : fail(name, reason);
}

async function post(path, body, { timeout = 8000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(`${BASE_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await res.json();
    return { status: res.status, data };
  } catch (e) {
    if (e.name === 'AbortError') return { status: 504, data: { error: 'Gateway Timeout' }, timedOut: true };
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function get(path) {
  const res = await fetch(`${BASE_URL}${path}`);
  const data = await res.json();
  return { status: res.status, data };
}

async function pollStatus(requestId, { maxAttempts = 20, intervalMs = 2000 } = {}) {
  for (let i = 0; i < maxAttempts; i++) {
    const { data } = await get(`/status/${requestId}`);
    if (data.status !== 'PENDING') return data;
    await new Promise(r => setTimeout(r, intervalMs));
  }
  return { status: 'PENDING' }; // still unresolved
}

function uid() {
  return `test_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

// ─── Test Suites ─────────────────────────────────────────────────────────────

async function testHealth() {
  section('Health');
  const { status, data } = await get('/health');
  assert(status === 200, 'GET /health returns 200', `got ${status}`);
  assert(typeof data.mode === 'string', 'response has mode field', JSON.stringify(data));
  assert(typeof data.uptime === 'number', 'response has uptime field', JSON.stringify(data));
}

async function testValidation() {
  section('Validation — POST /pay');

  const base = { requestId: uid(), accountNumber: '1234567890', bankCode: 'CHASUS33', amount: 10 };

  const missing = async (field, body) => {
    const { status, data } = await post('/pay', body);
    assert(status === 400, `missing ${field} → 400`, `got ${status}: ${JSON.stringify(data)}`);
    assert(typeof data.error === 'string', `missing ${field} → error message`, JSON.stringify(data));
  };

  await missing('requestId',     { ...base, requestId: '' });
  await missing('accountNumber', { ...base, accountNumber: '' });
  await missing('bankCode',      { ...base, bankCode: '' });
  await missing('amount (zero)', { ...base, amount: 0 });
  await missing('amount (neg)',  { ...base, amount: -5 });
  await missing('amount (str)',  { ...base, amount: '10' });
}

async function testBlockedAccounts() {
  section('Blocked Accounts — deterministic FAILED');

  const cases = [
    { accountNumber: '9000000001', expectedError: 'Account frozen' },
    { accountNumber: '9000000002', expectedError: 'Insufficient funds' },
    { accountNumber: '9000000003', expectedError: 'Account closed' },
  ];

  for (const { accountNumber, expectedError } of cases) {
    const requestId = uid();
    const { status, data } = await post('/pay', {
      requestId,
      accountNumber,
      bankCode: 'BOFAUS3N',
      amount: 50,
    });

    assert(status === 200, `${accountNumber} → HTTP 200`, `got ${status}`);
    assert(data.status === 'FAILED', `${accountNumber} → status FAILED`, JSON.stringify(data));
    assert(data.error === expectedError, `${accountNumber} → error "${expectedError}"`, `got "${data.error}"`);

    // Confirm /status also reflects FAILED
    const { data: statusData } = await get(`/status/${requestId}`);
    assert(statusData.status === 'FAILED', `${accountNumber} → /status returns FAILED`, JSON.stringify(statusData));
    assert(statusData.error === expectedError, `${accountNumber} → /status error matches`, `got "${statusData.error}"`);
  }
}

async function testNormalAccountShape() {
  section('Normal Accounts — response shape');

  const VALID_STATUSES = new Set(['SUCCESS', 'FAILED', 'PENDING']);

  const requestId = uid();
  const { status, data, timedOut } = await post('/pay', {
    requestId,
    accountNumber: '1234567890',
    bankCode: 'CHASUS33',
    amount: 99.99,
  });

  if (timedOut) {
    ok('POST /pay completed (timed out client-side → 504 path)');
    // Payment may still be processing — poll status
    const statusData = await pollStatus(requestId);
    assert(
      VALID_STATUSES.has(statusData.status),
      `/status resolves after client timeout (got: ${statusData.status})`,
      JSON.stringify(statusData),
    );
    if (statusData.status === 'SUCCESS') {
      assert(typeof statusData.transactionId === 'string', 'SUCCESS has transactionId', JSON.stringify(statusData));
    }
  } else {
    assert(status === 200, 'POST /pay → HTTP 200', `got ${status}`);
    assert(VALID_STATUSES.has(data.status), `response status is valid (got: ${data.status})`, JSON.stringify(data));

    if (data.status === 'SUCCESS') {
      assert(typeof data.transactionId === 'string', 'SUCCESS has transactionId', JSON.stringify(data));
    }
    if (data.status === 'FAILED') {
      assert(typeof data.error === 'string', 'FAILED has error message', JSON.stringify(data));
    }
  }
}

async function testStatusEndpoint() {
  section('Status Endpoint — GET /status/:requestId');

  // Unknown requestId → NOT_FOUND (still HTTP 200)
  const { status, data } = await get('/status/nonexistent_request_xyz');
  assert(status === 200, 'unknown requestId → HTTP 200', `got ${status}`);
  assert(data.status === 'NOT_FOUND', 'unknown requestId → NOT_FOUND', JSON.stringify(data));

  // Known blocked payment → FAILED
  const requestId = uid();
  await post('/pay', { requestId, accountNumber: '9000000001', bankCode: 'BOFAUS3N', amount: 10 });
  const { data: statusData } = await get(`/status/${requestId}`);
  assert(statusData.status === 'FAILED', 'known FAILED payment → status FAILED', JSON.stringify(statusData));
}

async function testIdempotency() {
  section('Idempotency — same requestId sent twice');

  // Use a blocked account so the outcome is deterministic
  const requestId = uid();
  const body = { requestId, accountNumber: '9000000002', bankCode: 'BOFAUS3N', amount: 25 };

  const first  = await post('/pay', body);
  const second = await post('/pay', body);

  assert(first.data.status === 'FAILED',  'first call → FAILED', JSON.stringify(first.data));
  assert(second.data.status === 'FAILED', 'second call → FAILED (idempotent or reprocessed, same outcome)', JSON.stringify(second.data));
  assert(first.data.error === second.data.error, 'both calls return same error', `"${first.data.error}" vs "${second.data.error}"`);
}

async function testTimeoutAndPoll() {
  section('Timeout + Status Polling (may take up to ~40s)');

  // We trigger multiple requests until one hits the timeout path,
  // then verify /status eventually resolves.
  // To avoid waiting forever, cap at 3 attempts.
  let hit = false;

  for (let i = 0; i < 10 && !hit; i++) {
    const requestId = uid();
    const { timedOut, data } = await post('/pay', {
      requestId,
      accountNumber: '1234567890',
      bankCode: 'CHASUS33',
      amount: 1,
    }, { timeout: 45000 });

    if (timedOut || (data && data.error === 'Gateway Timeout')) {
      hit = true;
      ok('triggered a 504 Gateway Timeout');

      console.log('    \x1b[2mPolling /status until resolved…\x1b[0m');
      const resolved = await pollStatus(requestId, { maxAttempts: 30, intervalMs: 2000 });

      assert(
        resolved.status === 'SUCCESS' || resolved.status === 'FAILED',
        `/status resolves after timeout (got: ${resolved.status})`,
        JSON.stringify(resolved),
      );
    }
  }

  if (!hit) {
    console.log('  \x1b[33m⚠\x1b[0m  No timeout triggered in 10 attempts (Mode may be A/low timeout rate) — skipping poll test');
  }
}

async function testAdminEndpoints() {
  section('Admin Endpoints');

  const headers = { 'x-admin-key': ADMIN_KEY };

  // GET /admin/mode
  const modeRes = await fetch(`${BASE_URL}/admin/mode`, { headers });
  const modeData = await modeRes.json();
  assert(modeRes.status === 200, 'GET /admin/mode → 200', `got ${modeRes.status}`);
  assert(['A', 'B', 'C'].includes(modeData.mode), `mode is A/B/C (got: ${modeData.mode})`, JSON.stringify(modeData));

  // GET /admin/transactions
  const txRes = await fetch(`${BASE_URL}/admin/transactions`, { headers });
  const txData = await txRes.json();
  assert(txRes.status === 200, 'GET /admin/transactions → 200', `got ${txRes.status}`);
  assert(typeof txData.count === 'number', 'transactions response has count', JSON.stringify(txData));
  assert(Array.isArray(txData.transactions), 'transactions response has array', JSON.stringify(txData));

  // Unauthorized
  const unauth = await fetch(`${BASE_URL}/admin/mode`);
  assert(unauth.status === 401 || unauth.status === 503, 'missing key → 401/503', `got ${unauth.status}`);
}

// ─── Runner ──────────────────────────────────────────────────────────────────

async function run() {
  console.log(`\x1b[1mMock Payment API — Test Scenarios\x1b[0m`);
  console.log(`Target: ${BASE_URL}\n`);

  try {
    await testHealth();
    await testValidation();
    await testBlockedAccounts();
    await testNormalAccountShape();
    await testStatusEndpoint();
    await testIdempotency();
    await testAdminEndpoints();
    await testTimeoutAndPoll();
  } catch (e) {
    console.error('\n\x1b[31mUnexpected error:\x1b[0m', e.message);
    process.exit(1);
  }

  const total = passed + failed;
  const color = failed === 0 ? '\x1b[32m' : '\x1b[31m';
  console.log(`\n${color}${passed}/${total} tests passed\x1b[0m`);
  process.exit(failed > 0 ? 1 : 0);
}

run();
