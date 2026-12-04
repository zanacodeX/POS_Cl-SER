const express = require('express');
const router = express.Router();
const { query, transaction } = require('../config/db');
const { verifyToken } = require('../middleware/auth');
const { roundQty, round2, getProductUnits, attachUnits } = require('../services/units');

router.use(verifyToken);

function conflict(message) {
  const err = new Error(message);
  err.statusCode = 409;
  return err;
}

function normalizeUnitsInput(rawUnits, fallback) {
  let units = Array.isArray(rawUnits) ? rawUnits : [];
  units = units.map((u, idx) => ({
    label: String(u.label || fallback.base_unit || 'pcs').trim().slice(0, 20) || 'pcs',
    factor: roundQty(Number(u.factor) > 0 ? Number(u.factor) : 1) || 1,
    price: round2(Number(u.price) >= 0 && u.price !== '' && u.price !== null ? Number(u.price) : (fallback.price || 0)),
    cost: round2(Number(u.cost) || 0),
    barcode: u.barcode ? String(u.barcode).trim() : null,
    allow_decimal: u.allow_decimal ? 1 : 0,
    is_default: u.is_default ? 1 : 0,
    sort_order: Number.isFinite(Number(u.sort_order)) ? Number(u.sort_order) : idx
  }));

  if (units.length === 0) {
    units = [{
      label: fallback.base_unit || 'pcs',
      factor: 1,
      price: round2(fallback.price || 0),
      cost: round2(fallback.cost || 0),
      barcode: null,
      allow_decimal: fallback.unit_type === 'loose' ? 1 : 0,
      is_default: 1,
      sort_order: 0
    }];
  }

  let defaultIndex = units.findIndex((u) => u.is_default === 1);
  if (defaultIndex === -1) defaultIndex = 0;
  units = units.map((u, i) => {
    const isDefault = i === defaultIndex ? 1 : 0;
    const allowDecimal = fallback.unit_type === 'loose' && isDefault ? 1 : u.allow_decimal;
    return { ...u, is_default: isDefault, allow_decimal: allowDecimal };
  });
  return { units, defaultUnit: units[defaultIndex] };
}

async function assertBarcodesUnique(conn, codes, excludeProductId) {
  const seen = new Set();
  for (const raw of codes) {
    if (!raw) continue;
    const code = String(raw).trim();
    if (!code) continue;
    if (seen.has(code)) throw conflict('Barcode already exists.');
    seen.add(code);
    const [prod] = await conn.query(
      'SELECT id FROM products WHERE barcode = ? AND id != ? LIMIT 1',
      [code, excludeProductId || 0]
    );
    if (prod.length > 0) throw conflict('Barcode already exists.');
    const [unit] = await conn.query(
      'SELECT id FROM product_units WHERE barcode = ? AND product_id != ? LIMIT 1',
      [code, excludeProductId || 0]
    );
    if (unit.length > 0) throw conflict('Barcode already exists.');
  }
}

async function insertUnits(conn, productId, units) {
  for (const u of units) {
    await conn.query(
      `INSERT INTO product_units (product_id, label, factor, price, cost, barcode, allow_decimal, is_default, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [productId, u.label, u.factor, u.price, u.cost, u.barcode, u.allow_decimal, u.is_default, u.sort_order]
    );
  }
}

router.get('/', async (req, res) => {
  try {
    const { search, category_id, low_stock, has_discount, active, page, limit } = req.query;
    const pageNum = Math.max(1, parseInt(page) || 1);
    const limitNum = Math.min(200, Math.max(1, parseInt(limit) || 50));
    const offset = (pageNum - 1) * limitNum;

    let where = ['p.active = 1'];
    let params = [];

    if (search) {
      where.push('(p.name LIKE ? OR p.barcode LIKE ? OR p.id IN (SELECT product_id FROM product_units WHERE barcode LIKE ?))');
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (category_id) {
      where.push('p.category_id = ?');
      params.push(category_id);
    }
    if (low_stock === 'true') {
      where.push('p.quantity <= p.low_stock_threshold');
    }
    if (has_discount === 'true') {
      where.push('p.discount_type IS NOT NULL');
    }
    if (active === 'false') {
      where = ['1=1'];
    }

    const whereClause = where.join(' AND ');
    const countResult = await query(`SELECT COUNT(*) AS total FROM products p WHERE ${whereClause}`, params);
    const total = countResult[0].total;

    const products = await query(
      `SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE ${whereClause} ORDER BY p.id DESC LIMIT ? OFFSET ?`,
      [...params, limitNum, offset]
    );

    // Attach price tiers and selling units
    if (products.length > 0) {
      const ids = products.map(p => p.id);
      const tiers = await query(
        `SELECT * FROM product_price_tiers WHERE product_id IN (${ids.map(() => '?').join(',')}) ORDER BY product_id, min_qty ASC`,
        ids
      );
      const tierMap = {};
      for (const t of tiers) {
        if (!tierMap[t.product_id]) tierMap[t.product_id] = [];
        tierMap[t.product_id].push(t);
      }
      for (const p of products) {
        p.price_tiers = tierMap[p.id] || [];
      }
      await attachUnits(query, products);
    }

    res.json({ data: products, total, page: pageNum, limit: limitNum });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error.' });
  }
});

router.get('/barcode/:barcode', async (req, res) => {
  try {
    const code = req.params.barcode;
    // Look for a unit (pack/kg/piece) barcode first
    const unitProducts = await query(
      `SELECT p.*, c.name AS category_name, pu.id AS matched_unit_id
       FROM product_units pu
       JOIN products p ON p.id = pu.product_id
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE pu.barcode = ? AND p.active = 1 LIMIT 1`,
      [code]
    );
    const products = unitProducts.length > 0
      ? unitProducts
      : await query(
        'SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.barcode = ? AND p.active = 1 LIMIT 1',
        [code]
      );
    if (products.length === 0) {
      return res.status(404).json({ error: 'Product not found.' });
    }
    const product = { ...products[0] };
    const matchedUnitId = product.matched_unit_id;
    delete product.matched_unit_id;
    const tiers = await query(
      'SELECT * FROM product_price_tiers WHERE product_id = ? ORDER BY min_qty ASC',
      [product.id]
    );
    const units = await getProductUnits(query, product.id);
    const matched_unit = matchedUnitId
      ? units.find((u) => Number(u.id) === Number(matchedUnitId)) || null
      : null;
    res.json({ ...product, price_tiers: tiers, units, matched_unit });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error.' });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const products = await query(
      'SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.id = ?',
      [req.params.id]
    );
    if (products.length === 0) {
      return res.status(404).json({ error: 'Product not found.' });
    }
    const tiers = await query(
      'SELECT * FROM product_price_tiers WHERE product_id = ? ORDER BY min_qty ASC',
      [req.params.id]
    );
    const units = await getProductUnits(query, products[0].id);
    res.json({ ...products[0], price_tiers: tiers, units });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error.' });
  }
});

router.post('/', async (req, res) => {
  try {
    const {
      barcode, name, category_id, batch_no, expiry_date, mfg_date, price, cost, quantity,
      low_stock_threshold, discount_type, discount_value, discount_min_qty, discount_valid_from,
      discount_valid_to, bundle_qty, bundle_price, unit_type, base_unit, units
    } = req.body;

    if (!name) {
      return res.status(400).json({ error: 'Name is required.' });
    }
    const resolvedUnitType = ['unit', 'loose', 'dual', 'pack', 'multi'].includes(unit_type) ? unit_type : 'unit';
    const resolvedBaseUnit = (base_unit || 'pcs').toString().trim().slice(0, 20) || 'pcs';
    const hasUnitsInput = Array.isArray(units) && units.length > 0;
    if (!hasUnitsInput && (price === undefined || price === null || price === '')) {
      return res.status(400).json({ error: 'Price is required.' });
    }

    const { units: unitList, defaultUnit } = normalizeUnitsInput(units, {
      base_unit: resolvedBaseUnit,
      price: price !== undefined && price !== null && price !== '' ? round2(price) : 0,
      cost: round2(cost || 0),
      unit_type: resolvedUnitType
    });

    const finalPrice = hasUnitsInput ? defaultUnit.price : round2(price);
    const finalCost = hasUnitsInput ? defaultUnit.cost : round2(cost || 0);

    const productId = await transaction(async (conn) => {
      await assertBarcodesUnique(conn, [barcode, ...unitList.map(u => u.barcode)], 0);
      const [result] = await conn.query(
        `INSERT INTO products (barcode, name, category_id, batch_no, expiry_date, mfg_date, price, cost, unit_type, base_unit, quantity, low_stock_threshold, discount_type, discount_value, discount_min_qty, discount_valid_from, discount_valid_to, bundle_qty, bundle_price)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          barcode || null, name, category_id || null, batch_no || null, expiry_date || null, mfg_date || null,
          finalPrice, finalCost, resolvedUnitType, resolvedBaseUnit, roundQty(quantity || 0),
          roundQty(low_stock_threshold !== undefined && low_stock_threshold !== '' ? low_stock_threshold : 5),
          discount_type || null, discount_value || null,
          discount_min_qty !== undefined && discount_min_qty !== '' ? roundQty(discount_min_qty) : 1,
          discount_valid_from || null, discount_valid_to || null,
          bundle_qty !== undefined && bundle_qty !== '' ? roundQty(bundle_qty) : null,
          bundle_price !== undefined && bundle_price !== '' ? bundle_price : null
        ]
      );
      await insertUnits(conn, result.insertId, unitList);
      return result.insertId;
    });

    const product = await query(
      'SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.id = ?',
      [productId]
    );
    product[0].units = await getProductUnits(query, productId);
    product[0].price_tiers = [];
    res.status(201).json(product[0]);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY' || err.statusCode === 409) {
      return res.status(409).json({ error: err.message || 'Barcode already exists.' });
    }
    res.status(500).json({ error: 'Internal server error.' });
  }
});

router.put('/:id', async (req, res) => {
  try {
    const products = await query('SELECT * FROM products WHERE id = ?', [req.params.id]);
    if (products.length === 0) {
      return res.status(404).json({ error: 'Product not found.' });
    }
    const existing = products[0];
    const {
      barcode, name, category_id, batch_no, expiry_date, mfg_date, price, cost, quantity,
      low_stock_threshold, discount_type, discount_value, discount_min_qty, discount_valid_from,
      discount_valid_to, bundle_qty, bundle_price, unit_type, base_unit, units
    } = req.body;

    const resolvedUnitType = ['unit', 'loose', 'dual', 'pack', 'multi'].includes(unit_type)
      ? unit_type
      : existing.unit_type || 'unit';
    const resolvedBaseUnit = (base_unit !== undefined ? base_unit : existing.base_unit) || 'pcs';
    const hasUnitsInput = Array.isArray(units) && units.length > 0;

    let unitList = null;
    let defaultUnit = null;
    if (hasUnitsInput) {
      const normalized = normalizeUnitsInput(units, {
        base_unit: resolvedBaseUnit,
        price: price !== undefined && price !== null && price !== '' ? round2(price) : round2(existing.price),
        cost: round2(cost !== undefined ? cost : existing.cost),
        unit_type: resolvedUnitType
      });
      unitList = normalized.units;
      defaultUnit = normalized.defaultUnit;
    }

    const finalPrice = defaultUnit ? defaultUnit.price : (price !== undefined && price !== null && price !== '' ? round2(price) : existing.price);
    const finalCost = defaultUnit ? defaultUnit.cost : (cost !== undefined ? round2(cost) : existing.cost);

    await transaction(async (conn) => {
      if (unitList) {
        await assertBarcodesUnique(conn, [barcode !== undefined ? barcode : existing.barcode, ...unitList.map(u => u.barcode)], existing.id);
        await conn.query('DELETE FROM product_units WHERE product_id = ?', [existing.id]);
      } else if (barcode !== undefined && barcode) {
        const [unit] = await conn.query(
          'SELECT id FROM product_units WHERE barcode = ? AND product_id != ? LIMIT 1',
          [barcode, existing.id]
        );
        if (unit.length > 0) throw conflict('Barcode already exists.');
      }

      await conn.query(
        `UPDATE products SET barcode = ?, name = COALESCE(?, name), category_id = ?, batch_no = ?, expiry_date = ?, mfg_date = ?,
           price = ?, cost = ?, unit_type = ?, base_unit = ?, quantity = COALESCE(?, quantity), low_stock_threshold = COALESCE(?, low_stock_threshold),
           discount_type = ?, discount_value = ?, discount_min_qty = ?, discount_valid_from = ?, discount_valid_to = ?, bundle_qty = ?, bundle_price = ? WHERE id = ?`,
        [
          barcode !== undefined ? (barcode || null) : existing.barcode,
          name || null,
          category_id !== undefined ? (category_id || null) : existing.category_id,
          batch_no !== undefined ? batch_no : existing.batch_no,
          expiry_date !== undefined ? expiry_date : existing.expiry_date,
          mfg_date !== undefined ? mfg_date : existing.mfg_date,
          finalPrice, finalCost, resolvedUnitType, resolvedBaseUnit,
          quantity !== undefined && quantity !== '' ? roundQty(quantity) : null,
          low_stock_threshold !== undefined && low_stock_threshold !== '' ? roundQty(low_stock_threshold) : null,
          discount_type !== undefined ? discount_type : existing.discount_type,
          discount_value !== undefined ? discount_value : existing.discount_value,
          discount_min_qty !== undefined && discount_min_qty !== '' ? roundQty(discount_min_qty) : existing.discount_min_qty,
          discount_valid_from !== undefined ? discount_valid_from : existing.discount_valid_from,
          discount_valid_to !== undefined ? discount_valid_to : existing.discount_valid_to,
          bundle_qty !== undefined && bundle_qty !== '' ? roundQty(bundle_qty) : null,
          bundle_price !== undefined && bundle_price !== '' ? bundle_price : null,
          existing.id
        ]
      );

      if (unitList) {
        await insertUnits(conn, existing.id, unitList);
      }
    });

    const updated = await query(
      'SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.id = ?',
      [existing.id]
    );
    updated[0].units = await getProductUnits(query, existing.id);
    updated[0].price_tiers = await query(
      'SELECT * FROM product_price_tiers WHERE product_id = ? ORDER BY min_qty ASC',
      [existing.id]
    );
    res.json(updated[0]);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY' || err.statusCode === 409) {
      return res.status(409).json({ error: err.message || 'Barcode already exists.' });
    }
    res.status(500).json({ error: 'Internal server error.' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const products = await query('SELECT * FROM products WHERE id = ?', [req.params.id]);
    if (products.length === 0) {
      return res.status(404).json({ error: 'Product not found.' });
    }
    await query('UPDATE products SET active = 0 WHERE id = ?', [req.params.id]);
    res.json({ message: 'Product deactivated successfully.' });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error.' });
  }
});

router.post('/bulk-delete', async (req, res) => {
  try {
    const { ids } = req.body;
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'IDs array is required.' });
    }
    const placeholders = ids.map(() => '?').join(',');
    await query(`UPDATE products SET active = 0 WHERE id IN (${placeholders})`, ids);
    res.json({ message: `${ids.length} product(s) deactivated.` });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error.' });
  }
});

module.exports = router;
