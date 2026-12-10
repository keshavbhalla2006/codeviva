require('dotenv').config();
const app = require('./app');
const { sequelize } = require('./models');

const PORT = process.env.PORT || 5000;

(async () => {
  try {
    await sequelize.authenticate();
    await sequelize.sync({ alter: process.env.DB_ALTER === 'true' });
    app.listen(PORT, () => console.log(`CodeViva API listening on port ${PORT}`));
  } catch (err) {
    console.error('Startup failed:', err.message); // server does not start if the DB is down
    process.exit(1);
  }
})();