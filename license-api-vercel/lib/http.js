function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function send(res, data, code) {
  res.statusCode = code || 200;
  res.setHeader('Content-Type', 'application/json');
  setCors(res);
  res.end(JSON.stringify(data));
}

function options(res) {
  res.statusCode = 204;
  setCors(res);
  res.end();
}

async function readJson(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body.length) {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return await new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function getQuery(req) {
  if (req.query) return req.query;
  try {
    const url = new URL(req.url, 'http://localhost');
    return Object.fromEntries(url.searchParams.entries());
  } catch {
    return {};
  }
}

function requireSecret(input) {
  return String((input && input.secret) || '').trim() === (process.env.ADMIN_SECRET || 'posadmin2024');
}

module.exports = { setCors, send, options, readJson, getQuery, requireSecret };
