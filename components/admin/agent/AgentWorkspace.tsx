'use client';
// 업무 보조 패널 안쪽: 인플루언서 찾기 → 제안서 → 보낸 기록. 옆 패널과 '새 창으로' 작은 창이 같이 쓴다.
import { useCallback, useEffect, useState } from 'react';
import s from './agent.module.css';

type Status = { instagram: boolean; claude: boolean; mail: boolean; dailyLimit: number | null; sentToday: number; actor: { kind: 'admin' | 'staff'; name: string } };
type Product = { id: string; name: string; brand: string | null; category: string | null; defaultCommission: number | null; mainImage: string | null };
type Creator = {
  username: string; source: string; followers: number | null; avgEngagement: number | null; groupbuyPosts: number;
  score: number; reason: string; bioEmail: string | null; contactEmail: string | null; contacted: boolean; profilePictureUrl: string | null;
};
type Proposal = {
  id: string; product_id: string; product_name: string | null; username: string; to_email: string | null; subject: string; body: string;
  dm_text: string; status: string; last_error: string | null; canSend: boolean; created_by_name: string | null; approved_by_name: string | null;
  preview: { to: string; subject: string; text: string; hash: string } | null;
};
type HistoryRow = { id: string; username: string; product_name: string | null; status: string; created_at: string; subject: string; created_by_name: string | null; approved_by_name: string | null };
type StaffRow = { userId: string; email: string; name: string | null; addedAt: string };
type Tab = 'find' | 'proposal' | 'history' | 'staff';

const SOURCE: Record<string, string> = { seed: '등록된 인플루언서', manual: '직접 입력', tagged: '우리 계정 태그', mention: '함께 언급된 계정', web: '웹 검색' };
const STATUS: Record<string, string> = { draft: '초안', sending: '보내는 중', sent: '메일 보냄', failed: '보내기 실패', review: '확인 필요', dm_copied: 'DM 보냄' };

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) }, cache: 'no-store' });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof body.error === 'string' ? body.error : '요청이 실패했어요. 잠시 후 다시 해 주세요.');
  return body as T;
}

function followers(n: number | null) {
  if (n === null) return '-';
  return n >= 10_000 ? `${(n / 10_000).toFixed(n >= 100_000 ? 0 : 1)}만` : n.toLocaleString('ko-KR');
}

export default function AgentWorkspace() {
  const [tab, setTab] = useState<Tab>('find');
  const [status, setStatus] = useState<Status | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [productId, setProductId] = useState('');
  const [draftFor, setDraftFor] = useState<Creator | null>(null);
  const [proposalId, setProposalId] = useState<string | null>(null);

  const refreshStatus = useCallback(() => { api<Status>('/api/admin/agent/status').then(setStatus).catch(() => setStatus(null)); }, []);
  useEffect(() => {
    refreshStatus();
    api<Product[]>('/api/admin/agent/products').then(list => { setProducts(list); setProductId(id => id || list[0]?.id || ''); }).catch(() => setProducts([]));
  }, [refreshStatus]);

  const product = products.find(p => p.id === productId) ?? null;

  return <>
    <div className={s.status} aria-label="연결 상태">
      <span className={`${s.chip} ${status?.instagram ? s.chipOn : ''}`}>인스타 {status?.instagram ? '연결됨' : '미연결'}</span>
      <span className={`${s.chip} ${status?.claude ? s.chipOn : ''}`}>Claude {status?.claude ? '연결됨' : '미연결'}</span>
      <span className={`${s.chip} ${status?.mail ? s.chipOn : ''}`}>
        메일 {status?.mail ? `오늘 ${status.sentToday}/${status.dailyLimit}통` : '설정 전'}
      </span>
    </div>
    <div className={s.tabs} role="tablist">
      <button role="tab" aria-selected={tab === 'find'} onClick={() => setTab('find')}>인플루언서 찾기</button>
      <button role="tab" aria-selected={tab === 'proposal'} onClick={() => setTab('proposal')}>제안서</button>
      <button role="tab" aria-selected={tab === 'history'} onClick={() => setTab('history')}>보낸 기록</button>
      {status?.actor.kind === 'admin' && <button role="tab" aria-selected={tab === 'staff'} onClick={() => setTab('staff')}>직원</button>}
    </div>
    <div className={s.body} role="tabpanel">
      {tab === 'find' && <FindTab products={products} productId={productId} setProductId={setProductId}
        onDraft={c => { setDraftFor(c); setProposalId(null); setTab('proposal'); }} />}
      {tab === 'proposal' && <ProposalTab key={draftFor?.username ?? ''} products={products} product={product} productId={productId} setProductId={setProductId}
        creator={draftFor} proposalId={proposalId} setProposalId={setProposalId} onSent={refreshStatus}
        onNew={() => { setDraftFor(null); setProposalId(null); }} />}
      {tab === 'history' && <HistoryTab onOpen={id => { setProposalId(id); setTab('proposal'); }} />}
      {tab === 'staff' && status?.actor.kind === 'admin' && <StaffTab />}
    </div>
  </>;
}

function ProductSelect({ products, value, onChange }: { products: Product[]; value: string; onChange: (id: string) => void }) {
  return <label className={s.field}><span>공구 상품</span>
    <select value={value} onChange={e => onChange(e.target.value)}>
      {!products.length && <option value="">상품이 없어요</option>}
      {products.map(p => <option key={p.id} value={p.id}>{p.name}{p.brand ? ` · ${p.brand}` : ''}</option>)}
    </select>
  </label>;
}

function FindTab({ products, productId, setProductId, onDraft }: {
  products: Product[]; productId: string; setProductId: (id: string) => void; onDraft: (c: Creator) => void;
}) {
  const [minF, setMinF] = useState('10000');
  const [maxF, setMaxF] = useState('300000');
  const [usernames, setUsernames] = useState('');
  const [useWeb, setUseWeb] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [list, setList] = useState<Creator[] | null>(null);

  async function find() {
    setBusy(true); setError(null); setNotes([]);
    try {
      const r = await api<{ creators: Creator[]; notes: string[] }>('/api/admin/agent/find', {
        method: 'POST', body: JSON.stringify({ productId, minFollowers: Number(minF), maxFollowers: Number(maxF), usernames, useWeb }),
      });
      setList(r.creators); setNotes(r.notes);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  async function act(c: Creator, action: 'exclude' | 'use-email') {
    if (action === 'exclude' && !confirm(`@${c.username} 을(를) 후보에서 뺄까요? 다음 검색에도 나오지 않아요.`)) return;
    try {
      await api('/api/admin/agent/creators', { method: 'POST', body: JSON.stringify({ username: c.username, action, email: c.bioEmail }) });
      setList(prev => prev?.flatMap(x => x.username !== c.username ? [x] : action === 'exclude' ? [] : [{ ...x, contactEmail: x.bioEmail }]) ?? null);
    } catch (e) { setError((e as Error).message); }
  }

  return <>
    <ProductSelect products={products} value={productId} onChange={setProductId} />
    <div className={s.row}>
      <label className={s.field}><span>팔로워 최소</span><input inputMode="numeric" value={minF} onChange={e => setMinF(e.target.value.replace(/\D/g, ''))} /></label>
      <label className={s.field}><span>최대</span><input inputMode="numeric" value={maxF} onChange={e => setMaxF(e.target.value.replace(/\D/g, ''))} /></label>
    </div>
    <label className={s.field}><span>같이 볼 계정 (선택)</span>
      <textarea rows={2} value={usernames} onChange={e => setUsernames(e.target.value)} placeholder="@계정 또는 인스타 주소. 여러 개는 줄바꿈이나 쉼표로" style={{ minHeight: 56 }} />
    </label>
    <label className={s.check}><input type="checkbox" checked={useWeb} onChange={e => setUseWeb(e.target.checked)} /> 웹 검색으로 후보 더 찾기</label>
    <button className={s.primary} disabled={busy || !productId} onClick={find}>{busy ? '찾는 중… (30초쯤 걸려요)' : '맞는 인플루언서 찾기'}</button>
    {error && <p className={s.error} role="alert">{error}</p>}
    {notes.map(n => <p key={n} className={s.note}>{n}</p>)}
    {list && !list.length && !error && <p className={s.empty}>조건에 맞는 계정이 없어요. 팔로워 범위를 넓히거나 아는 계정을 넣어 보세요.</p>}
    {list && list.length > 0 && <div className={s.list}>
      {list.map(c => <article key={c.username} className={s.card}>
        <div className={s.cardTop}>
          {c.profilePictureUrl ? <img className={s.avatar} src={c.profilePictureUrl} alt="" referrerPolicy="no-referrer" /> : <span className={s.avatar} />}
          <div>
            <a href={`https://www.instagram.com/${c.username}/`} target="_blank" rel="noopener noreferrer">@{c.username}</a>
            <div className={s.meta}>팔로워 {followers(c.followers)}{c.avgEngagement !== null ? ` · 반응률 ${(c.avgEngagement * 100).toFixed(1)}%` : ''}</div>
          </div>
          <span className={s.score} title="맞는 정도 (100점)">{c.score}</span>
        </div>
        <p className={s.reason}>{c.reason}</p>
        <div className={s.badges}>
          <span className={s.badge}>{SOURCE[c.source] ?? c.source}</span>
          {c.groupbuyPosts > 0 && <span className={s.badge}>최근 공구·협찬 글 {c.groupbuyPosts}</span>}
          {c.contacted && <span className={`${s.badge} ${s.badgeWarn}`}>이 상품으로 이미 연락함</span>}
        </div>
        {c.contactEmail ? <div className={s.email}>보낼 주소: <b>{c.contactEmail}</b></div>
          : c.bioEmail ? <div className={s.email}>소개글 메일: {c.bioEmail}
            <button className={s.secondary} style={{ minHeight: 26 }} onClick={() => act(c, 'use-email')}>이 주소로 보내기</button></div>
          : <div className={s.email}>공개된 메일이 없어요. DM으로 연락해 주세요.</div>}
        <div className={s.cardActions}>
          <button className={s.go} onClick={() => onDraft(c)}>제안서 쓰기</button>
          <button onClick={() => act(c, 'exclude')}>제외</button>
        </div>
      </article>)}
    </div>}
  </>;
}

function ProposalTab({ products, product, productId, setProductId, creator, proposalId, setProposalId, onSent, onNew }: {
  products: Product[]; product: Product | null; productId: string; setProductId: (id: string) => void; creator: Creator | null;
  proposalId: string | null; setProposalId: (id: string | null) => void; onSent: () => void; onNew: () => void;
}) {
  const [username, setUsername] = useState(creator?.username ?? '');
  const [rate, setRate] = useState(String(product?.defaultCommission ?? 10));
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [note, setNote] = useState('');
  const [toEmail, setToEmail] = useState(creator?.contactEmail ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [p, setP] = useState<Proposal | null>(null);
  const [edit, setEdit] = useState({ subject: '', body: '', dm: '', toEmail: '' });
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState(false);

  const show = useCallback((row: Proposal) => {
    setP(row); setEdit({ subject: row.subject, body: row.body, dm: row.dm_text, toEmail: row.to_email ?? '' }); setConfirming(false); setCopied(false);
  }, []);
  const load = async (id: string) => show(await api<Proposal>(`/api/admin/agent/proposals/${id}`));
  useEffect(() => {
    if (!proposalId) return;
    let live = true;
    api<Proposal>(`/api/admin/agent/proposals/${proposalId}`)
      .then(row => { if (live) show(row); })
      .catch(e => { if (live) setError((e as Error).message); });
    return () => { live = false; };
  }, [proposalId, show]);
  const chooseProduct = (id: string) => {
    setProductId(id);
    const next = products.find(x => x.id === id);
    if (next?.defaultCommission !== null && next?.defaultCommission !== undefined) setRate(String(next.defaultCommission));
  };

  async function run(fn: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const createDraft = () => run(async () => {
    const r = await api<{ id: string; notice: string | null }>('/api/admin/agent/proposals', {
      method: 'POST', body: JSON.stringify({ productId, username, commissionRate: Number(rate), startDate: start, endDate: end, note, toEmail }),
    });
    setNotice(r.notice); setProposalId(r.id);
  });

  const save = async () => {
    if (!p) return;
    await api(`/api/admin/agent/proposals/${p.id}`, { method: 'PATCH', body: JSON.stringify({ action: 'edit', ...edit }) });
    await load(p.id);
  };

  const move = (action: 'dm-sent' | 'mark-sent' | 'back-to-draft', question: string) => run(async () => {
    if (!p || !confirm(question)) return;
    await api(`/api/admin/agent/proposals/${p.id}`, { method: 'PATCH', body: JSON.stringify({ action, confirmed: true }) });
    await load(p.id);
  });

  const send = () => run(async () => {
    if (!p?.preview) return;
    await api(`/api/admin/agent/proposals/${p.id}/send`, { method: 'POST', body: JSON.stringify({ confirmed: true, confirmHash: p.preview.hash }) })
      .catch(async e => { await load(p.id).catch(() => {}); throw e; });
    setNotice('메일을 보냈어요.'); onSent(); await load(p.id);
  });

  if (!p || p.id !== proposalId) return <>
    <ProductSelect products={products} value={productId} onChange={chooseProduct} />
    <label className={s.field}><span>인스타 계정</span><input value={username} onChange={e => setUsername(e.target.value)} placeholder="@계정" /></label>
    <div className={s.row}>
      <label className={`${s.field} ${s.narrow}`}><span>수수료율 (%)</span><input inputMode="decimal" value={rate} onChange={e => setRate(e.target.value)} /></label>
      <label className={s.field}><span>받는 메일 (선택)</span><input type="email" value={toEmail} onChange={e => setToEmail(e.target.value)} placeholder="없으면 DM 문구만 써요" /></label>
    </div>
    <div className={s.row}>
      <label className={s.field}><span>시작일</span><input type="date" value={start} onChange={e => setStart(e.target.value)} /></label>
      <label className={s.field}><span>종료일</span><input type="date" value={end} onChange={e => setEnd(e.target.value)} /></label>
    </div>
    <label className={s.field}><span>덧붙일 말 (선택)</span><input value={note} onChange={e => setNote(e.target.value)} placeholder="예: 샘플 먼저 보내 드릴 수 있어요" /></label>
    <button className={s.primary} disabled={busy || !productId || !username.trim()} onClick={createDraft}>{busy ? '초안 쓰는 중…' : '제안서 초안 쓰기'}</button>
    {error && <p className={s.error} role="alert">{error}</p>}
  </>;

  const draft = p.status === 'draft';
  return <>
    <p className={s.meta}>{p.product_name ?? '상품'} · <a href={`https://www.instagram.com/${p.username}/`} target="_blank" rel="noopener noreferrer">@{p.username}</a> · <b className={s[`status_${p.status}`]}>{STATUS[p.status] ?? p.status}</b>{p.created_by_name ? ` · 작성 ${p.created_by_name}` : ''}{p.approved_by_name ? ` · 보냄 ${p.approved_by_name}` : ''}</p>
    {notice && <p className={s.ok}>{notice}</p>}
    {error && <p className={s.error} role="alert">{error}</p>}
    {p.status === 'review' && <p className={s.note}>보냈는지 확실하지 않아요. Gmail 보낸편지함에서 이 메일을 찾아 본 뒤 아래에서 골라 주세요.</p>}

    {confirming && p.preview ? <>
      <p className={s.previewHead}>받는 사람 <b>{p.preview.to}</b></p>
      <p className={s.previewHead}>제목 <b>{p.preview.subject}</b></p>
      <pre className={s.preview}>{p.preview.text}</pre>
      <p className={s.hint}>이 내용 그대로 나가요. 광고 표시와 수신거부 안내는 법에 따라 자동으로 붙어요.</p>
      <div className={s.actions}>
        <button className={s.primary} disabled={busy} onClick={send}>{busy ? '보내는 중…' : '이대로 보내기'}</button>
        <button className={s.secondary} disabled={busy} onClick={() => setConfirming(false)}>고치기</button>
      </div>
    </> : <>
      <label className={s.field}><span>받는 메일</span><input type="email" disabled={!draft} value={edit.toEmail} onChange={e => setEdit({ ...edit, toEmail: e.target.value })} placeholder="메일이 없으면 비워 두고 DM으로" /></label>
      <label className={s.field}><span>제목</span><input disabled={!draft} value={edit.subject} onChange={e => setEdit({ ...edit, subject: e.target.value })} /></label>
      <label className={s.field}><span>본문</span><textarea className={s.tall} disabled={!draft} value={edit.body} onChange={e => setEdit({ ...edit, body: e.target.value })} /></label>
      <label className={s.field}><span>DM 문구</span><textarea disabled={!draft} value={edit.dm} onChange={e => setEdit({ ...edit, dm: e.target.value })} /></label>
      {draft && <div className={s.actions}>
        {p.canSend
          ? <button className={s.primary} disabled={busy || !edit.toEmail.trim()} onClick={() => run(async () => { await save(); setConfirming(true); })}>메일 보내기 전 확인</button>
          : <p className={s.note} style={{ flex: '1 1 100%' }}>메일 발송 설정이 아직 없어요. DM 문구는 바로 쓸 수 있어요.</p>}
        <button className={s.secondary} disabled={busy} onClick={() => run(async () => { await save(); setNotice('저장했어요.'); })}>저장</button>
        <button className={s.secondary} disabled={busy} onClick={() => run(async () => {
          await save(); await navigator.clipboard.writeText(edit.dm); setCopied(true);
          window.open(`https://ig.me/m/${p.username}`, '_blank', 'noopener');
        })}>DM 문구 복사하고 열기</button>
        {copied && <button className={s.secondary} disabled={busy} onClick={() => move('dm-sent', 'DM을 보냈다고 기록할까요?')}>DM 보냈어요</button>}
      </div>}
      {p.status === 'review' && <div className={s.actions}>
        <button className={s.secondary} disabled={busy} onClick={() => move('mark-sent', '보낸편지함에 있었나요? 보낸 것으로 기록할게요.')}>보낸편지함에 있음</button>
        <button className={s.secondary} disabled={busy} onClick={() => move('back-to-draft', '보낸편지함에 없었나요? 초안으로 되돌릴게요.')}>없음, 초안으로</button>
      </div>}
      {p.status === 'failed' && <div className={s.actions}>
        <button className={s.secondary} disabled={busy} onClick={() => move('back-to-draft', '주소를 고쳐 다시 보낼 수 있게 초안으로 되돌릴까요?')}>초안으로 되돌리기</button>
      </div>}
    </>}
    <div className={s.actions}><button className={s.secondary} onClick={() => { setNotice(null); onNew(); }}>새 제안서</button></div>
  </>;
}

function HistoryTab({ onOpen }: { onOpen: (id: string) => void }) {
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api<HistoryRow[]>('/api/admin/agent/proposals').then(setRows).catch(e => setError((e as Error).message)); }, []);
  if (error) return <p className={s.error}>{error}</p>;
  if (!rows) return <p className={s.empty}>불러오는 중…</p>;
  if (!rows.length) return <p className={s.empty}>아직 만든 제안서가 없어요.</p>;
  return <div className={s.history}>
    {rows.map(r => <button key={r.id} onClick={() => onOpen(r.id)}>
      <div className={s.meta}>{new Date(r.created_at).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' })} · {r.product_name ?? '상품'} · <b className={s[`status_${r.status}`]}>{STATUS[r.status] ?? r.status}</b>{(r.approved_by_name ?? r.created_by_name) ? ` · ${r.approved_by_name ?? r.created_by_name}` : ''}</div>
      <div><b>@{r.username}</b> {r.subject}</div>
    </button>)}
  </div>;
}

// 관리자만 보는 직원 명단. 직원은 사이트 회원으로 가입한 뒤 이 사이트 주소의 /agent 에서 패널을 쓴다.
function StaffTab() {
  const [rows, setRows] = useState<StaffRow[] | null>(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [origin, setOrigin] = useState('');
  useEffect(() => {
    let live = true;
    api<StaffRow[]>('/api/admin/agent/staff').then(r => { if (live) setRows(r); }).catch(e => { if (live) setError((e as Error).message); });
    queueMicrotask(() => { if (live) setOrigin(window.location.origin); });
    return () => { live = false; };
  }, []);
  async function add() {
    setBusy(true); setError(null); setNotice(null);
    try {
      const added = await api<StaffRow>('/api/admin/agent/staff', { method: 'POST', body: JSON.stringify({ email }) });
      setRows(list => [...(list ?? []).filter(r => r.userId !== added.userId), added]);
      setEmail(''); setNotice(`${added.name ?? added.email}님을 직원으로 등록했어요.`);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function remove(r: StaffRow) {
    if (!window.confirm(`${r.name ?? r.email}님을 직원에서 뺄까요? 바로 패널을 쓸 수 없게 돼요.`)) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      await api('/api/admin/agent/staff', { method: 'DELETE', body: JSON.stringify({ userId: r.userId, confirmed: true }) });
      setRows(list => (list ?? []).filter(x => x.userId !== r.userId));
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <>
    <p className={s.hint}>직원은 사이트에 회원가입한 계정으로 로그인한 뒤 <b>{origin || ''}/agent</b> 에서 패널을 써요. 주문·정산·고객 정보가 있는 관리자 화면은 볼 수 없어요.</p>
    <div className={s.row}>
      <label className={s.field}><span>직원 회원 이메일</span><input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="가입할 때 쓴 이메일" /></label>
    </div>
    <button className={s.primary} disabled={busy || !email.trim()} onClick={add}>직원으로 등록</button>
    {notice && <p className={s.ok}>{notice}</p>}
    {error && <p className={s.error} role="alert">{error}</p>}
    {!rows ? <p className={s.empty}>불러오는 중…</p> : !rows.length ? <p className={s.empty}>등록된 직원이 없어요.</p> :
      <ul className={s.staffList}>
        {rows.map(r => <li key={r.userId}>
          <div><b>{r.name ?? r.email}</b><div className={s.meta}>{r.email} · {new Date(r.addedAt).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' })} 등록</div></div>
          <button className={s.secondary} disabled={busy} onClick={() => remove(r)}>빼기</button>
        </li>)}
      </ul>}
  </>;
}
