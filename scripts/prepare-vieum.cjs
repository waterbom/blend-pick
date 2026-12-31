// 븨움(VIEUM)의 예약 테이블 준비 — LIMEN 과 같은 구조(limen.sql)를 자기 테이블 이름과 객실로 만든다.
// 아직 배포 과정(.github/workflows/deploy.yml)에 넣지 않았다. 숙소 정보가 확정되어 published 를 켤 때 함께 넣는다.
const fs = require('node:fs'), path = require('node:path');
const { VIEUM } = require('../lib/vieum.cjs');

function schema(stay) {
  const rooms = Object.keys(stay.roomNames);
  if (!/^[a-z][a-z0-9]*$/.test(stay.table) || stay.table === 'jshouse' || !rooms.length || !rooms.every(key => /^[a-z][a-z0-9]*$/.test(key))) throw Error('invalid stay definition');
  return fs.readFileSync(path.join(__dirname, 'limen.sql'), 'utf8')
    .replace(/^\s*--.*$/gm, '') // 설명은 LIMEN 이야기라 뺀다
    .replaceAll('jshouse_', `${stay.table}_`)
    .replaceAll("IN ('one','two')", `IN (${rooms.map(key => `'${key}'`).join(',')})`)
    .replaceAll("DEFAULT 'two'", `DEFAULT '${rooms[0]}'`);
}
async function prepare(pool, stay = VIEUM) {
  await pool.query(schema(stay));
}
module.exports = { prepare, schema };
if (require.main === module) {
  if (!VIEUM.published) { console.error('숙소 정보가 확정되지 않아 테이블을 만들지 않습니다 (lib/vieum.cjs 의 published).'); process.exit(1); }
  require('@next/env').loadEnvConfig(process.cwd(), false);
  const { Pool } = require('pg');
  if (!process.env.SHOP_DATABASE_URL) throw Error('SHOP_DATABASE_URL is required');
  const pool = new Pool({ connectionString: process.env.SHOP_DATABASE_URL, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 5000 });
  prepare(pool)
    .then(() => console.log('VIEUM schema ready; existing settings and bookings preserved'))
    .catch(() => { console.error('VIEUM schema migration failed'); process.exitCode = 1; })
    .finally(() => pool.end());
}
