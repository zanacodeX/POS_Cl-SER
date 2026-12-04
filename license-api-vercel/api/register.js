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
    const company = String(input.company || '').trim();
    const domain = String(input.domain || '').trim();

    if (!key || !mac) {
      return send(res, { error: 'Missing key or mac' }, 400);
    }

    const licenses = await query('SELECT * FROM licenses WHERE product_key = ?', [key]);
    const license = licenses[0];
    if (!license) {
      return send(res, { error: 'Invalid product key' }, 403);
    }
    if (license.status === 'deactivated') {
      return send(res, { error: 'Product key has been deactivated' }, 403);
    }

    const blacklist = await query('SELECT id FROM blacklist WHERE mac_address = ?', [mac]);
    if (blacklist.length) {
      return send(res, { error: 'This server has been deactivated' }, 403);
    }

    const existingRows = await query('SELECT * FROM activations WHERE mac_address = ?', [mac]);
    const existing = existingRows[0];

    if (existing) {
      if (existing.product_key === key) {
        return send(res, {
          valid: true,
          message: 'Already registered',
          company: existing.company_name,
        });
      }
      await execute('UPDATE activations SET product_key = ? WHERE mac_address = ?', [key, mac]);
      await execute("UPDATE licenses SET status = 'used' WHERE product_key = ?", [key]);
      return send(res, { valid: true, message: 'Re-registered with new key' });
    }

    if (license.status === 'used') {
      const actRows = await query('SELECT * FROM activations WHERE product_key = ?', [key]);
      const act = actRows[0];
      if (act && act.mac_address !== mac) {
        return send(res, { error: 'This key is already activated on another server' }, 403);
      }
    }

    await execute(
      'INSERT INTO activations (product_key, mac_address, company_name, domain_url) VALUES (?, ?, ?, ?)',
      [key, mac, company, domain]
    );
    await execute("UPDATE licenses SET status = 'used' WHERE product_key = ?", [key]);

    return send(res, { valid: true, message: 'Activated successfully' });
  } catch (err) {
    console.error('register error:', err);
    return send(res, { error: err.message || 'Server error' }, 500);
  }
};
