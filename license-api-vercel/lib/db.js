const mysql = require('mysql2/promise');

let pool;

function buildPool() {
  const config = {
    host: process.env.TIDB_HOST,
    port: parseInt(process.env.TIDB_PORT || '4000', 10),
    user: process.env.TIDB_USER,
    password: process.env.TIDB_PASSWORD,
    database: process.env.TIDB_DB || 'pos_system',
    waitForConnections: true,
    connectionLimit: parseInt(process.env.TIDB_CONNECTION_LIMIT || '2', 10),
    maxIdle: 1,
    idleTimeout: 30000,
    queueLimit: 0,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
    dateStrings: true,
  };

  if (process.env.TIDB_TLS !== 'false') {
    config.ssl = { minVersion: 'TLSv1.2' };
    if (process.env.TIDB_SSL_REJECT_UNAUTHORIZED === 'false') {
      config.ssl.rejectUnauthorized = false;
    }
  }

  return mysql.createPool(config);
}

function getPool() {
  if (!pool) pool = buildPool();
  return pool;
}

async function query(sql, params) {
  const [rows] = await getPool().query(sql, params || []);
  return rows;
}

async function execute(sql, params) {
  const [result] = await getPool().execute(sql, params || []);
  return result;
}

module.exports = { getPool, query, execute };
