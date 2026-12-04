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

    const found = await query('SELECT id FROM licenses WHERE product_key = ?', [key]);
    if (!found.length) return send(res, { error: 'Key not found' }, 404);

    await execute('DELETE FROM blacklist WHERE product_key = ?', [key]);
    await execute('DELETE FROM activations WHERE product_key = ?', [key]);
    await execute('DELETE FROM licenses WHERE product_key = ?', [key]);

    return send(res, {
      valid: true,
      message: `Key ${key} and all its data deleted permanently.`,
    });
  } catch (err) {
    console.error('admin delete error:', err);
    return send(res, { error: err.message || 'Server error' }, 500);
  }
};
