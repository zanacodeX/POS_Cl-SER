const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const { query, transaction } = require('../config/db');
const { verifyToken } = require('../middleware/auth');
const { roundQty, round2, isIntegerQty, isDecimalUnit, resolveItemUnit } = require('../services/units');

router.use(verifyToken);

function generateInvoiceNo() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const suffix = uuidv4().replace(/-/g, '').substring(0, 4).toUpperCase();
  return `INV-${y}${m}${d}-${suffix}`;
}

router.post('/', async (req, res) => {
  try {
    const { customer_id, items, payment_method, amount_tendered, discount, discount_percentage } = req.body;
    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Items array is required.' });
    }
    const invoiceNo = generateInvoiceNo();
    let subtotal = 0;
    const orderItems = [];
    for (const item of items) {
      const qty = roundQty(item.quantity);
      if (!item.product_id || !qty || qty <= 0) {
        return res.status(400).json({ error: 'Each item must have a valid product_id and quantity.' });
      }
      const products = await query(
        'SELECT id, name, price, cost, quantity, unit_type, base_unit FROM products WHERE id = ? AND active = 1',
        [item.product_id]
      );
      if (products.length === 0) {
        return res.status(404).json({ error: `Product id ${item.product_id} not found.` });
      }
      const product = products[0];
      const unit = await resolveItemUnit(query, product, item.unit_id);
      const allowDecimal = isDecimalUnit(unit, product);
      if (!allowDecimal && !isIntegerQty(qty)) {
        return res.status(400).json({ error: `${product.name} is sold in whole ${unit.label} units.` });
      }
      const factor = roundQty(unit.factor) || 1;
      const baseQty = roundQty(qty * factor);
      const available = roundQty(product.quantity);
      if (available < baseQty) {
        return res.status(400).json({ error: `Insufficient stock for ${product.name}. Available: ${available} ${product.base_unit || 'pcs'}` });
      }
      const unitPrice = round2(unit.price);
      const unitCost = round2(unit.cost !== undefined && unit.cost !== null ? unit.cost : product.cost);
      const itemLineDiscount = parseFloat(item.line_discount) || 0;
      const itemSubtotal = round2(unitPrice * qty);
      const itemCost = round2(unitCost * qty);
      const itemProfit = round2(itemSubtotal - itemCost);
      subtotal += itemSubtotal;
      orderItems.push({
        product_id: product.id,
        product_name: product.name,
        quantity: qty,
        unit_id: unit.id || null,
        unit_label: unit.label,
        unit_factor: factor,
        base_quantity: baseQty,
        unit_price: unitPrice,
        unit_cost: unitCost,
        profit: itemProfit,
        subtotal: itemSubtotal,
        line_discount: itemLineDiscount
      });
    }
    let discountAmt = parseFloat(discount) || 0;
    if (discount_percentage && !discount) {
      discountAmt = parseFloat((subtotal * parseFloat(discount_percentage) / 100).toFixed(2));
    }
    const tax = parseFloat((subtotal * 0.05).toFixed(2));
    const total = parseFloat((subtotal - discountAmt + tax).toFixed(2));
    let totalProfit = parseFloat(orderItems.reduce((s, i) => s + i.profit, 0).toFixed(2));
    if (totalProfit > 0 && subtotal > 0) {
      totalProfit = parseFloat((totalProfit * (1 - discountAmt / subtotal)).toFixed(2));
    }
    const tendered = parseFloat(amount_tendered) || 0;
    const change = parseFloat(Math.max(0, tendered - total).toFixed(2));

    const result = await transaction(async (conn) => {
      const [orderResult] = await conn.query(
        `INSERT INTO orders (invoice_no, user_id, customer_id, subtotal, discount, tax, total, profit, payment_method, amount_tendered, change_due)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [invoiceNo, req.user.id, customer_id || null, subtotal, discountAmt, tax, total, totalProfit, payment_method || 'cash', tendered, change]
      );
      const orderId = orderResult.insertId;
      for (const oi of orderItems) {
        await conn.query(
          'INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_label, unit_factor, base_quantity, unit_price, unit_cost, profit, subtotal, line_discount) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [orderId, oi.product_id, oi.product_name, oi.quantity, oi.unit_label, oi.unit_factor, oi.base_quantity, oi.unit_price, oi.unit_cost, oi.profit, oi.subtotal, oi.line_discount]
        );
        await conn.query('UPDATE products SET quantity = quantity - ? WHERE id = ?', [oi.base_quantity, oi.product_id]);
      }
      const dueAmount = parseFloat(Math.max(0, total - tendered).toFixed(2));
      if (dueAmount > 0 && customer_id) {
        await conn.query('UPDATE customers SET balance = balance + ? WHERE id = ?', [dueAmount, customer_id]);
      }
      const itemsDiscountTotal = parseFloat(orderItems.reduce((s, i) => s + i.line_discount, 0).toFixed(2));
      const orderDiscount = parseFloat((discountAmt - itemsDiscountTotal).toFixed(2));
      const [orderRows] = await conn.query('SELECT * FROM orders WHERE id = ?', [orderId]);
      const [itemRows] = await conn.query('SELECT * FROM order_items WHERE order_id = ?', [orderId]);
      return { ...orderRows[0], items: itemRows, discount_percentage: discount_percentage || null, items_discount_total: itemsDiscountTotal, order_discount: orderDiscount };
    });
    res.status(201).json(result);
  } catch (err) {
    console.error('Order error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

router.get('/', async (req, res) => {
  try {
    const { page, limit, date, status: orderStatus, search } = req.query;
    const pageNum = Math.max(1, parseInt(page) || 1);
    const limitNum = Math.min(200, Math.max(1, parseInt(limit) || 20));
    const offset = (pageNum - 1) * limitNum;
    let where = [];
    let params = [];
    if (date) {
      where.push('DATE(o.created_at) = ?');
      params.push(date);
    }
    if (orderStatus) {
      where.push('o.status = ?');
      params.push(orderStatus);
    }
    if (search) {
      where.push('o.invoice_no LIKE ?');
      params.push(`%${search}%`);
    }
    const whereClause = where.length > 0 ? 'WHERE ' + where.join(' AND ') : '';
    const countResult = await query(`SELECT COUNT(*) AS total FROM orders o ${whereClause}`, params);
    const total = countResult[0].total;
    const orders = await query(
      `SELECT o.*, u.full_name AS user_name, c.name AS customer_name
       FROM orders o
       LEFT JOIN users u ON u.id = o.user_id
       LEFT JOIN customers c ON c.id = o.customer_id
       ${whereClause}
       ORDER BY o.id DESC LIMIT ? OFFSET ?`,
      [...params, limitNum, offset]
    );
    res.json({ data: orders, total, page: pageNum, limit: limitNum });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error.' });
  }
});

router.get('/invoice/:invoice_no', async (req, res) => {
  try {
    const orders = await query(
      `SELECT o.*, u.full_name AS user_name, c.name AS customer_name
       FROM orders o
       LEFT JOIN users u ON u.id = o.user_id
       LEFT JOIN customers c ON c.id = o.customer_id
       WHERE o.invoice_no = ?`,
      [req.params.invoice_no]
    );
    if (orders.length === 0) {
      return res.status(404).json({ error: 'Order not found.' });
    }
    const items = await query('SELECT * FROM order_items WHERE order_id = ?', [orders[0].id]);
    res.json({ ...orders[0], items });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error.' });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const orders = await query(
      `SELECT o.*, u.full_name AS user_name, c.name AS customer_name
       FROM orders o
       LEFT JOIN users u ON u.id = o.user_id
       LEFT JOIN customers c ON c.id = o.customer_id
       WHERE o.id = ?`,
      [req.params.id]
    );
    if (orders.length === 0) {
      return res.status(404).json({ error: 'Order not found.' });
    }
    const items = await query('SELECT * FROM order_items WHERE order_id = ?', [orders[0].id]);
    res.json({ ...orders[0], items });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error.' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const [order] = await query('SELECT * FROM orders WHERE id = ?', [req.params.id]);
    if (!order) return res.status(404).json({ error: 'Order not found.' });

    await transaction(async (conn) => {
      const items = await conn.query('SELECT * FROM order_items WHERE order_id = ?', [req.params.id]);
      for (const item of items[0]) {
        const restoreQty = item.base_quantity !== null && item.base_quantity !== undefined
          ? roundQty(item.base_quantity)
          : roundQty(Number(item.quantity || 0) * Number(item.unit_factor || 1));
        if (item.product_id) {
          await conn.query('UPDATE products SET quantity = quantity + ? WHERE id = ?', [restoreQty, item.product_id]);
        }
      }
      await conn.query('DELETE FROM order_items WHERE order_id = ?', [req.params.id]);
      await conn.query('DELETE FROM orders WHERE id = ?', [req.params.id]);
    });
    res.json({ message: 'Order deleted successfully.' });
  } catch (err) {
    console.error('Delete order error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

router.post('/bulk-delete', async (req, res) => {
  try {
    const { ids } = req.body;
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'IDs array is required.' });
    }
    await transaction(async (conn) => {
      const placeholders = ids.map(() => '?').join(',');
      const [items] = await conn.query(
        `SELECT * FROM order_items WHERE order_id IN (${placeholders})`,
        ids
      );
      for (const item of items) {
        const restoreQty = item.base_quantity !== null && item.base_quantity !== undefined
          ? roundQty(item.base_quantity)
          : roundQty(Number(item.quantity || 0) * Number(item.unit_factor || 1));
        if (item.product_id) {
          await conn.query('UPDATE products SET quantity = quantity + ? WHERE id = ?', [restoreQty, item.product_id]);
        }
      }
      await conn.query(`DELETE FROM order_items WHERE order_id IN (${placeholders})`, ids);
      await conn.query(`DELETE FROM orders WHERE id IN (${placeholders})`, ids);
    });
    res.json({ message: `${ids.length} order(s) deleted.` });
  } catch (err) {
    console.error('Bulk delete order error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

router.get('/customer/:customer_id', async (req, res) => {
  try {
    const { page, limit } = req.query;
    const pageNum = Math.max(1, parseInt(page) || 1);
    const limitNum = Math.min(200, Math.max(1, parseInt(limit) || 20));
    const offset = (pageNum - 1) * limitNum;
    const params = [req.params.customer_id];
    const countResult = await query('SELECT COUNT(*) AS total FROM orders WHERE customer_id = ?', params);
    const total = countResult[0].total;
    const orders = await query(
      `SELECT o.*, u.full_name AS user_name, c.name AS customer_name
       FROM orders o
       LEFT JOIN users u ON u.id = o.user_id
       LEFT JOIN customers c ON c.id = o.customer_id
       WHERE o.customer_id = ?
       ORDER BY o.id DESC LIMIT ? OFFSET ?`,
      [...params, limitNum, offset]
    );
    res.json({ data: orders, total, page: pageNum, limit: limitNum });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error.' });
  }
});

module.exports = router;
