const express = require('express');
const path = require('path');
const app = express();

app.use(express.json());

// Docs
app.use(express.static(path.join(__dirname, '..', 'public')));

// Routes
app.use('/health', require('./routes/health'));
app.use('/pay', require('./routes/pay'));
app.use('/status', require('./routes/status'));
app.use('/admin', require('./middleware/adminAuth'), require('./routes/admin'));

// 404 fallback
app.use((req, res) => {
  res.status(404).json({ error: 'Not found.' });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error.' });
});

module.exports = app;
