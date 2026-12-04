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

    const rows = await query(
      'SELECT id, mac_address FROM activations WHERE product_key = ? ORDER BY activated_at ASC LIMIT 1',
      [key]
    );
    const original = rows[0];
    if (!original) {
      return send(res, { error: 'No activations found for this key' }, 404);
    }

    const del = await execute(
      'DELETE FROM activations WHERE product_key = ? AND id != ?',
      [key, original.id]
    );
    const deleted = del.affectedRows || 0;

    return send(res, {
      valid: true,
      message: `Cleaned up. Kept activation for ${original.mac_address}, removed ${deleted} duplicate(s).`,
    });
  } catch (err) {
    console.error('admin cleanup error:', err);
    return send(res, { error: err.message || 'Server error' }, 500);
  }
};
