const { query, execute } = require('../../lib/db');
const { send, options, readJson, setCors, requireSecret } = require('../../lib/http');

module.exports = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') return options(res);
  if (req.method !== 'POST') return send(res, { error: 'Method not allowed' }, 405);

  try {
    const input = await readJson(req);
    if (!requireSecret(input)) {
      return send(res, { error: 'Unauthorized' }, 401);
    }

    const key = String(input.key || '').trim();
    if (!key) return send(res, { error: 'Missing key' }, 400);

    const activations = await query('SELECT * FROM activations WHERE product_key = ?', [key]);
    for (const act of activations) {
      await execute(
        "INSERT IGNORE INTO blacklist (mac_address, product_key, reason) VALUES (?, ?, 'Deactivated by admin')",
        [act.mac_address, key]
      );
    }
    await execute("UPDATE licenses SET status = 'deactivated' WHERE product_key = ?", [key]);

    return send(res, {
      valid: true,
      message: 'Key deactivated. The customer app will enter limited mode on next start.',
      affected_macs: activations.map((a) => a.mac_address),
    });
  } catch (err) {
    console.error('admin deactivate error:', err);
    return send(res, { error: err.message || 'Server error' }, 500);
  }
};
