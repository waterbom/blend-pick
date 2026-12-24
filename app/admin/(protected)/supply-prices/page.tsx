import Link from 'next/link';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { currentAdminSite } from '@/lib/admin-site';
import { verifyAdminToken } from '@/lib/auth';
import { validDateRange } from '@/lib/order-finance';
import { getSupplyPrices, supplyCost, SUPPLY_START, type SupplyProduct } from '@/lib/supply-prices';

export const dynamic = 'force-dynamic';

const path = '/admin/supply-prices';
const count = (n: number) => n.toLocaleString('ko-KR') + '개';
const won = (n: number) => n.toLocaleString('ko-KR') + '원';
const views = {
  all: '상품 전체', paid: '결제 내역 있음', changed: '단가 변동', missing: '주문 단가 미기록',
  unset: '현재 단가 미등록', review: '수량 확인 필요',
};

function priceRange(items: { price: number | null }[], missing: string) {
  if (!items.length) return '—';
  const prices = items.flatMap(i => i.price === null ? [] : [i.price]);
  if (!prices.length) return <span className="ops-warning">{missing}</span>;
  const low = Math.min(...prices), high = Math.max(...prices);
  return <>{won(low)}{low !== high && ' ~ ' + won(high)}
    {prices.length < items.length && <small className="ops-meta ops-warning">일부 {missing}</small>}</>;
}

function money(value: number | null) {
  return value === null ? <span className="ops-warning">확인 필요</span> : <strong>{won(value)}</strong>;
}

function ProductRow({ row, range }: { row: SupplyProduct; range: string }) {
  const p = row.catalog;
  const metadata = [p?.brand, p?.product_code, p ? p.archived ? '보관' : !p.visible ? '비전시' : '' : '주문 기록만 있음'].filter(Boolean);
  return <details className="supply-item">
    <summary className="supply-grid">
      <span className="supply-name"><strong>{row.name}</strong>
        {metadata.length > 0 && <span className="ops-meta">{metadata.join(' · ')}</span>}
        {row.changed && <span className="ops-status ops-status-preparing">단가 변동</span>}
        {row.review && <span className="ops-status ops-status-return_requested">수량 확인 필요</span>}
      </span>
      <span className="supply-price"><small>주문 당시 단가</small>{priceRange(row.history, '미기록')}</span>
      <span><small>현재 등록 단가</small>{priceRange(row.current, '미등록')}</span>
      <span><small>실판매</small>{row.history.length ? count(row.sold) : '—'}</span>
      <span><small>실판매 공급가</small>{!row.history.length ? '결제 없음' : money(row.cost)}</span>
      <span className="supply-toggle" aria-hidden="true" />
    </summary>
    <div className="supply-details">
      <div className="ops-section-heading"><h3>월별 · 옵션별 공급가</h3><span>같은 단가로 결제된 첫날과 마지막 날을 표시합니다.</span>
        {p && <Link className="ops-text-button" prefetch={false} href={'/admin/products/' + p.id + '/sales?' + range}>주문 상세</Link>}
      </div>
      {row.history.length ? <div className="ops-table-scroll">
        <table className="ops-table"><thead><tr>
          <th>결제일</th><th>주문 옵션</th><th>개당 공급가</th><th>결제</th><th>취소</th><th>반품</th><th>실판매</th><th>실판매 공급가</th>
        </tr></thead>
        <tbody>{row.history.map(h => <tr key={h.key}>
          <td>{h.first}{h.last !== h.first && ' ~ ' + h.last.slice(5)}</td><td>{h.label}</td>
          <td data-label="개당 공급가">{h.price === null ? <span className="ops-warning">미기록</span> : <strong>{won(h.price)}</strong>}</td>
          <td data-label="결제">{count(h.paid)}</td><td data-label="취소">{count(h.cancelled)}</td>
          <td data-label="반품">{count(h.returned)}</td><td data-label="실판매">{count(h.sold)}</td>
          <td data-label="실판매 공급가">{money(supplyCost(h))}</td>
        </tr>)}</tbody></table>
      </div> : <p className="ops-inline-empty">선택한 기간에 결제 내역이 없습니다.</p>}
      {p && <div className="supply-current">
        <strong>현재 등록 단가</strong>
        {row.current.map((o, i) => <span key={i}>{o.label}{!o.active && ' (중지)'} · {o.price === null ? '미등록' : won(o.price)}</span>)}
        {!p.archived && <Link href={'/admin/products/' + p.id} prefetch={false} className="ops-text-button">상품 설정</Link>}
      </div>}
    </div>
  </details>;
}

function periods(today: string) {
  const all = [{ label: '26년 8월부터', start: SUPPLY_START, end: today }];
  const month = new Date(today.slice(0, 7) + '-01T00:00:00Z');
  for (let i = 0; i < 6; i++) {
    const start = month.toISOString().slice(0, 10);
    if (start < SUPPLY_START) break;
    const end = i === 0 ? today : new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
    all.splice(1, 0, { label: (month.getUTCMonth() + 1) + '월', start, end });
    month.setUTCMonth(month.getUTCMonth() - 1);
  }
  return all;
}

export default async function SupplyPricesPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const token = (await cookies()).get('admin_token')?.value;
  if (!token || !await verifyAdminToken(token)) redirect('/login');
  if ((await currentAdminSite()).key !== 'sanjipick') notFound();

  const raw = await searchParams;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
  const from = raw.from === undefined ? SUPPLY_START : typeof raw.from === 'string' ? raw.from : '';
  const to = raw.to === undefined ? today : typeof raw.to === 'string' ? raw.to : '';
  const q = typeof raw.q === 'string' ? raw.q.trim().slice(0, 100) : '';
  const view = typeof raw.view === 'string' && Object.hasOwn(views, raw.view) ? raw.view : 'all';
  const range = new URLSearchParams({ from, to }).toString();
  let rows: SupplyProduct[] = [];
  let error = '';
  if (!from || !to || !validDateRange(from, to) || from < SUPPLY_START || to > today) {
    error = '2026년 8월 1일부터 오늘 사이에서 시작일과 종료일을 확인해주세요.';
  } else {
    try {
      const products = await getSupplyPrices(from, to);
      rows = products.filter(r => {
        if (view === 'paid' && !r.history.length) return false;
        if (view === 'changed' && !r.changed) return false;
        if (view === 'missing' && !r.missing) return false;
        if (view === 'review' && !r.review) return false;
        if (view === 'unset' && !r.current.some(o => o.price === null)) return false;
        return !q || [r.name, r.catalog?.product_code, r.catalog?.brand, ...r.current.map(o => o.label), ...r.history.map(h => h.label)]
          .join(' ').toLowerCase().includes(q.toLowerCase());
      });
    } catch (e) {
      console.error('[admin/supply-prices] lookup failed', e);
      error = '공급가를 불러오지 못했습니다. 잠시 후 다시 조회해주세요.';
    }
  }
  const paid = rows.filter(r => r.history.length);
  const missing = paid.filter(r => r.missing).length;
  const changed = paid.filter(r => r.changed).length;
  const incomplete = paid.filter(r => r.cost === null).length;
  const total = paid.reduce((n, r) => n + (r.cost ?? 0), 0);

  return <div className="ops-workspace supply-report">
    <header className="ops-page-heading">
      <h1>상품별 공급가</h1>
      <Link className="ops-button" href={'/admin/product-sales' + (error ? '' : '?' + range)}>상품별 판매실적</Link>
    </header>
    <section className="ops-list-panel" aria-label="공급가 검색">
      <nav className="ops-filter-strip" aria-label="결제 월 바로 선택">
        {periods(today).map(({ label, start, end }) => <Link key={label} prefetch={false} className="ops-filter-chip"
          aria-current={from === start && to === end ? 'page' : undefined}
          href={path + '?' + new URLSearchParams({ from: start, to: end, q, view })}>{label}</Link>)}
      </nav>
      <form action={path} key={range + view + q}>
        <div className="ops-period-row">
          <strong>결제일 · 한국시간</strong>
          <label>시작 <input type="date" name="from" min={SUPPLY_START} max={today} required defaultValue={from}/></label>
          <label>종료 <input type="date" name="to" min={SUPPLY_START} max={today} required defaultValue={to}/></label>
        </div>
        <div className="ops-toolbar">
          <input className="ops-search" aria-label="상품 또는 옵션 검색" name="q" placeholder="상품명 · 옵션 · 브랜드 · 상품코드" maxLength={100} defaultValue={q}/>
          <select aria-label="공급가 상태" name="view" defaultValue={view}>
            {Object.entries(views).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          <button className="ops-button ops-button-primary">조회</button>
          <Link className="ops-text-button" href={path}>초기화</Link>
        </div>
      </form>
    </section>
    {error ? <p role="alert" className="ops-error">{error}</p> : <section className="ops-list-panel" aria-label="상품별 공급가 목록">
      <div className="ops-sales-summary">
        <strong>조회 상품 {count(rows.length)}</strong><span>결제 상품 {count(paid.length)}</span>
        <span>단가 변동 {count(changed)}</span><span className={missing ? 'ops-warning' : ''}>주문 단가 미기록 {count(missing)}</span>
        {!!paid.length && <strong>실판매 공급가 합계 {incomplete || !Number.isSafeInteger(total) ? '확인 필요' : won(total)}</strong>}
      </div>
      <p className="supply-note">상품을 펼치면 월별·옵션별 단가와 수량을 볼 수 있습니다.</p>
      {!rows.length ? <p className="ops-empty">조건에 맞는 상품이 없습니다.</p> : <>
        <div className="supply-grid supply-header" aria-hidden="true">
          <span>상품 · 코드</span><span>주문 당시 단가</span><span>현재 등록 단가</span><span>실판매</span><span>실판매 공급가</span>
        </div>
        {rows.map(row => <ProductRow key={row.key + range} row={row} range={range}/>)}
      </>}
    </section>}
    <p className="supply-note">실판매 공급가는 주문 당시 단가에 취소·반품 완료분을 뺀 수량을 곱한 금액입니다.
      배송비·추가상품·설치비는 제외하며, 미기록 단가는 현재가로 대체하지 않습니다.</p>
  </div>;
}
