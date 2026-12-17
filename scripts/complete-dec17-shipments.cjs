const { recordDeliverySettlement } = require('../lib/delivery-settlement.cjs');

const key = 'complete-current-shipments-2026-12-17';
const cutoff = '2026-12-17T06:39:00Z';

// One operator-requested snapshot. Later shipments require carrier confirmation.
async function completeDec17Shipments(pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('commerce-data-migrations'))");
    const previous = await client.query('SELECT details FROM commerce_data_migrations WHERE key=$1', [key]);
    if (previous.rows.length) {
      await client.query('COMMIT');
      return { alreadyApplied: true };
    }
    const { rows } = await client.query(`SELECT id,site,status,order_number,total_amount,payment_method,payment_key
      FROM orders o
      WHERE site IN ('blendpick','sanjipick') AND order_type IN ('shop','campaign')
        AND status IN ('preparing','shipped')
        AND GREATEST(created_at,updated_at,shipped_at) <= $1::timestamptz
        AND NOT EXISTS (SELECT 1 FROM order_returns r WHERE r.order_id=o.id AND r.status IN ('requested','collecting'))
        AND NOT EXISTS (SELECT 1 FROM refund_operations f WHERE f.order_id=o.id AND f.status NOT IN ('completed','rejected'))
      ORDER BY id FOR UPDATE`, [cutoff]);
    const counts = { blendpick: {preparing:0, shipped:0}, sanjipick: {preparing:0, shipped:0} };
    for (const order of rows) {
      await client.query(`UPDATE orders SET status='delivered',delivered_at=COALESCE(delivered_at,NOW()),updated_at=NOW()
        WHERE id=$1`, [order.id]);
      await recordDeliverySettlement(client, order);
      counts[order.site][order.status]++;
    }
    const remaining = await client.query(`SELECT site,status,COUNT(*)::int AS count FROM orders
      WHERE site IN ('blendpick','sanjipick') AND order_type IN ('shop','campaign')
        AND status IN ('preparing','shipped','cancel_requested') GROUP BY site,status`);
    const details = { cutoff, counts, remaining: remaining.rows };
    const orders = rows.map(({id,site,status}) => ({id,site,status}));
    await client.query('INSERT INTO commerce_data_migrations(key,details) VALUES($1,$2::jsonb)', [key, JSON.stringify({...details,orders})]);
    await client.query('COMMIT');
    return details;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
module.exports = { completeDec17Shipments };
