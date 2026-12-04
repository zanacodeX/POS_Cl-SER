const crypto = require('crypto');
const { execute } = require('../../lib/db');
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

    const company = String(input.company || '').trim();

    let key = '';
    for (let attempt = 0; attempt < 5; attempt++) {
      key =
        'POS-' +
        crypto.randomBytes(2).toString('hex').toUpperCase() +
        '-' +
        crypto.randomBytes(2).toString('hex').toUpperCase();
      try {
        await execute(
          "INSERT INTO licenses (product_key, company_name, status) VALUES (?, ?, 'active')",
          [key, company]
        );
        break;
      } catch (err) {
        if (err.code !== 'ER_DUP_ENTRY' || attempt === 4) throw err;
      }
    }

    return send(res, {
      valid: true,
      product_key: key,
      company,
      message: 'Key created successfully',
    });
  } catch (err) {
    console.error('create-key error:', err);
    return send(res, { error: err.message || 'Server error' }, 500);
  }
};
