const { query, execute } = require('../lib/db');
const { send, options, readJson, setCors } = require('../lib/http');

module.exports = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') return options(res);
  if (req.method !== 'POST') return send(res, { error: 'Method not allowed' }, 405);

  try {
    const input = await readJson(req);
    const key = String(input.key || '').trim();
    const mac = String(input.mac || '').trim();

    if (!key || !mac) {
      return send(res, { error: 'Missing key or mac' }, 400);
    }

    const blacklist = await query('SELECT id FROM blacklist WHERE mac_address = ?', [mac]);
    if (blacklist.length) {
      return send(res, { valid: false, error: 'License has been deactivated' }, 403);
    }

    const licenses = await query('SELECT * FROM licenses WHERE product_key = ?', [key]);
    const license = licenses[0];
    if (!license) {
      return send(res, { valid: false, error: 'Invalid product key' }, 403);
    }
    if (license.status === 'deactivated') {
      return send(res, { valid: false, error: 'Product key has been deactivated' }, 403);
    }

    const activations = await query(
      'SELECT id FROM activations WHERE mac_address = ? AND product_key = ?',
      [mac, key]
    );
    if (activations.length) {
      return send(res, { valid: true, message: 'OK' });
    }

    if (license.status === 'active') {
      await execute(
        'INSERT INTO activations (product_key, mac_address) VALUES (?, ?) ON DUPLICATE KEY UPDATE product_key = VALUES(product_key)',
        [key, mac]
      );
      await execute("UPDATE licenses SET status = 'used' WHERE product_key = ?", [key]);
      return send(res, { valid: true, message: 'Activated on first use' });
    }

    return send(res, { valid: false, error: 'Not authorized' }, 403);
  } catch (err) {
    console.error('validate error:', err);
    return send(res, { error: err.message || 'Server error' }, 500);
  }
};
