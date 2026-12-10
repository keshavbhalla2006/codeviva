require('dotenv').config();
const fs = require('fs');
const { Sequelize } = require('sequelize');

let sequelize;

if (process.env.DB_DIALECT === 'sqlite') {
  // Only for quick tests without MySQL. Real runs use MySQL.
  sequelize = new Sequelize({
    dialect: 'sqlite',
    storage: process.env.DB_STORAGE || ':memory:',
    logging: false,
  });
} else {
  const dialectOptions = {};
  if (process.env.DB_SSL_CA) {
    dialectOptions.ssl = { ca: fs.readFileSync(process.env.DB_SSL_CA), rejectUnauthorized: true };
  }
  sequelize = new Sequelize(process.env.DB_NAME, process.env.DB_USER, process.env.DB_PASSWORD, {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT) || 3306,
    dialect: 'mysql',
    logging: false,
    dialectOptions,
  });
}

module.exports = sequelize;