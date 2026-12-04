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

    const del = await execute('DELETE FROM blacklist WHERE product_key = ?', [key]);
    const deleted = del.affectedRows || 0;

    const countRows = await query('SELECT COUNT(*) AS cnt FROM activations WHERE product_key = ?', [key]);
    const activationCount = Number(countRows[0] && countRows[0].cnt) || 0;
    const newStatus = activationCount > 0 ? 'used' : 'active';

    await execute('UPDATE licenses SET status = ? WHERE product_key = ?', [newStatus, key]);

    return send(res, {
      valid: true,
      message: `Key reactivated. ${deleted} blacklist entries removed.`,
    });
  } catch (err) {
    console.error('admin reactivate error:', err);
    return send(res, { error: err.message || 'Server error' }, 500);
  }
};
