const express = require('express');
const router = express.Router();
const store = require('../store');
const { getMode } = require('../probability');

const startTime = Date.now();

router.get('/', (req, res) => {
  res.json({
    status: 'ok',
    mode: getMode(),
    transactions: store.size(),
    uptime: Math.floor((Date.now() - startTime) / 1000),
  });
});

module.exports = router;
