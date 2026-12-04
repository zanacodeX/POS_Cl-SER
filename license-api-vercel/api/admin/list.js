const { query } = require('../../lib/db');
const { send, options, getQuery, setCors, requireSecret } = require('../../lib/http');

module.exports = async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') return options(res);

  try {
    const q = getQuery(req);
    if (!requireSecret(q)) {
      return send(res, { error: 'Unauthorized' }, 401);
    }

    const licenses = await query('SELECT * FROM licenses ORDER BY created_at DESC');
    const activations = await query('SELECT * FROM activations ORDER BY activated_at DESC');
    const blacklist = await query('SELECT * FROM blacklist ORDER BY created_at DESC');

    return send(res, { licenses, activations, blacklist });
  } catch (err) {
    console.error('admin list error:', err);
    return send(res, { error: err.message || 'Server error' }, 500);
  }
};
