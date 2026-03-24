const express = require('express');
const router = express.Router();
const store = require('../store');
const { getMode, getModeConfig, setMode, MODES } = require('../probability');

// GET /admin/mode
router.get('/mode', (req, res) => {
  res.json(getModeConfig());
});

// PUT /admin/mode
// Body: { "mode": "A" | "B" | "C" }
router.put('/mode', (req, res) => {
  const { mode } = req.body;
  if (!mode || !MODES[mode]) {
    return res.status(400).json({ error: 'mode must be "A", "B", or "C".' });
  }
  setMode(mode);
  res.json({ message: `Mode switched to ${mode}.`, ...getModeConfig() });
});

// GET /admin/transactions
router.get('/transactions', (req, res) => {
  const all = store.getAll();
  res.json({ count: all.length, transactions: all });
});

// DELETE /admin/transactions
router.delete('/transactions', (req, res) => {
  const deleted = store.clear();
  res.json({ message: 'All transactions cleared.', deleted });
});

module.exports = router;
