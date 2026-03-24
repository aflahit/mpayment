require('dotenv').config();
const app = require('./server');
const { getMode } = require('./probability');

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Mock Payment API running on port ${PORT}`);
  console.log(`Mode: ${getMode()} | Admin: ${process.env.ADMIN_KEY ? 'enabled' : 'DISABLED (set ADMIN_KEY)'}`);
});
