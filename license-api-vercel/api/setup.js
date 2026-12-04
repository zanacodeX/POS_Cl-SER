const { getPool } = require('../lib/db');
const { send, setCors } = require('../lib/http');

const TABLES = [
  `CREATE TABLE IF NOT EXISTS licenses (
    id INT AUTO_INCREMENT PRIMARY KEY,
    product_key VARCHAR(50) UNIQUE NOT NULL,
    company_name VARCHAR(255),
    status ENUM('active','used','deactivated') DEFAULT 'active',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS activations (
    id INT AUTO_INCREMENT PRIMARY KEY,
    product_key VARCHAR(50) NOT NULL,
    mac_address VARCHAR(50) NOT NULL,
    company_name VARCHAR(255),
    domain_url VARCHAR(255),
    activated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uk_mac (mac_address)
  )`,
  `CREATE TABLE IF NOT EXISTS blacklist (
    id INT AUTO_INCREMENT PRIMARY KEY,
    mac_address VARCHAR(50) NOT NULL,
    product_key VARCHAR(50),
    reason VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uk_mac (mac_address)
  )`,
];

module.exports = async (req, res) => {
  setCors(res);
  try {
    const pool = getPool();
    for (const ddl of TABLES) {
      await pool.query(ddl);
    }
    return send(res, {
      ok: true,
      message: 'License tables are ready',
      database: process.env.TIDB_DB || 'pos_system',
    });
  } catch (err) {
    console.error('setup error:', err);
    return send(res, { ok: false, error: err.message || 'Setup failed' }, 500);
  }
};
