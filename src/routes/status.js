const express = require('express');
const router = express.Router();
const store = require('../store');

/**
 * GET /status/:requestId
 *
 * Returns the current known state of a payment request.
 * Always returns HTTP 200 — NOT_FOUND is intentionally not a 404,
 * so candidates can't distinguish "never seen" from "we lost it".
 */
router.get('/:requestId', (req, res) => {
  const { requestId } = req.params;
  const txn = store.get(requestId);

  if (!txn) {
    return res.json({ status: 'NOT_FOUND' });
  }

  if (txn.status === 'SUCCESS') {
    return res.json({ status: 'SUCCESS', transactionId: txn.transactionId });
  }

  if (txn.status === 'FAILED') {
    return res.json({ status: 'FAILED', error: txn.error });
  }

  // PENDING: currently processing or outcome unknown (timeout in progress)
  return res.json({ status: 'PENDING' });
});

module.exports = router;
