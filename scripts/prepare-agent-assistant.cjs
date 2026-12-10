const fs = require('node:fs');
const path = require('node:path');

// 업무 보조 에이전트 테이블 준비. 기존 주문·상품·정산 테이블은 건드리지 않는다.
async function prepare(pool) {
  await pool.query(fs.readFileSync(path.join(__dirname, '../ops/sql/agent-assistant.sql'), 'utf8'));
}
module.exports = {prepare};

if (require.main === module) {
  require('@next/env').loadEnvConfig(process.cwd(), false);
  const {Pool} = require('pg');
  if (!process.env.SHOP_DATABASE_URL) { console.error('SHOP_DATABASE_URL 이 필요합니다.'); process.exit(1); }
  const pool = new Pool({connectionString: process.env.SHOP_DATABASE_URL, ssl: {rejectUnauthorized: false}, connectionTimeoutMillis: 5000});
  prepare(pool).then(() => { console.log('agent assistant tables ready'); return pool.end(); })
    .catch(async error => { console.error('AGENT_PREPARE_FAILED', error.code || error.message); await pool.end(); process.exit(1); });
}
