const { query, execute } = require('../lib/db');
const { send, options, readJson, setCors, requireSecret } = require('../lib/http');

module.exports = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') return options(res);
  if (req.method !== 'POST') return send(res, { error: 'Method not allowed' }, 405);

  try {
    const input = await readJson(req);
    const key = String(input.key || '').trim();
    const mac = String(input.mac || '').trim();

    if (!requireSecret(input)) {
      return send(res, { error: 'Unauthorized' }, 401);
    }

    if (mac) {
      await execute(
        "INSERT IGNORE INTO blacklist (mac_address, product_key, reason) VALUES (?, ?, 'Deactivated by admin')",
        [mac, key]
      );
      if (key) {
        await execute("UPDATE licenses SET status = 'deactivated' WHERE product_key = ?", [key]);
      }
      return send(res, { valid: true, message: 'Deactivated by MAC' });
    }

    if (key) {
      const activations = await query('SELECT * FROM activations WHERE product_key = ?', [key]);
      for (const act of activations) {
        await execute(
          "INSERT IGNORE INTO blacklist (mac_address, product_key, reason) VALUES (?, ?, 'Deactivated by admin (key based)')",
          [act.mac_address, key]
        );
      }
      await execute("UPDATE licenses SET status = 'deactivated' WHERE product_key = ?", [key]);
      return send(res, { valid: true, message: 'Deactivated by key' });
    }

    return send(res, { error: 'Missing key or mac' }, 400);
  } catch (err) {
    console.error('deactivate error:', err);
    return send(res, { error: err.message || 'Server error' }, 500);
  }
};
