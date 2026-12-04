function roundQty(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 1000) / 1000;
}

function round2(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function isIntegerQty(value) {
  return Math.abs(Number(value) - Math.round(Number(value))) < 0.0000001;
}

const DECIMAL_UNIT_LABELS = new Set(['kg', 'g', 'mg', 'l', 'liter', 'litre', 'ml', 'lb', 'oz']);

function isDecimalUnit(unit, product) {
  if (Number(unit.allow_decimal) === 1) return true;
  const label = String(unit.label || '').trim().toLowerCase();
  if (DECIMAL_UNIT_LABELS.has(label)) return true;
  if (!label) return DECIMAL_UNIT_LABELS.has(String((product && product.base_unit) || '').trim().toLowerCase());
  return false;
}

async function getProductUnits(query, productId) {
  return query(
    'SELECT * FROM product_units WHERE product_id = ? ORDER BY is_default DESC, sort_order ASC, id ASC',
    [productId]
  );
}

function fallbackUnit(product) {
  const allowDecimal = product.unit_type === 'loose';
  return {
    id: null,
    product_id: product.id,
    label: product.base_unit || 'pcs',
    factor: 1,
    price: product.price,
    cost: product.cost || 0,
    barcode: null,
    allow_decimal: allowDecimal ? 1 : 0,
    is_default: 1,
    sort_order: 0
  };
}

async function resolveItemUnit(query, product, unitId) {
  const units = await getProductUnits(query, product.id);
  let unit = null;
  if (unitId) {
    unit = units.find((u) => Number(u.id) === Number(unitId));
  }
  if (!unit) unit = units.find((u) => Number(u.is_default) === 1) || units[0];
  if (!unit) unit = fallbackUnit(product);
  return unit;
}

async function attachUnits(query, products) {
  if (!products || products.length === 0) return products;
  const ids = products.map((p) => p.id);
  const placeholders = ids.map(() => '?').join(',');
  const units = await query(
    `SELECT * FROM product_units WHERE product_id IN (${placeholders}) ORDER BY product_id, is_default DESC, sort_order ASC, id ASC`,
    ids
  );
  const map = {};
  for (const unit of units) {
    if (!map[unit.product_id]) map[unit.product_id] = [];
    map[unit.product_id].push(unit);
  }
  for (const product of products) {
    product.units = map[product.id] || [];
  }
  return products;
}

module.exports = {
  roundQty,
  round2,
  isIntegerQty,
  isDecimalUnit,
  getProductUnits,
  fallbackUnit,
  resolveItemUnit,
  attachUnits
};
