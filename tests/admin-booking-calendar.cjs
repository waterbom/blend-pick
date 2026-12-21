const test = require("node:test"), assert = require("node:assert/strict");
const React = require("react"), { renderToStaticMarkup } = require("react-dom/server");
const { load } = require("./support/load.cjs");
const { bookingMonth, bookingLanes } = load("lib/admin-booking-calendar.ts");
const bar = (id, start, end, extra={}) => ({id, code: "TEST-" + id, guest: "예시 고객", room: "테스트 트윈", start, end, label:"예약 확정", tone:"confirmed", ...extra});

test("month generation handles February and the new year in KST date labels", () => {
  assert.equal(bookingMonth("2028-01-31",1).days.length,29);
  assert.equal(bookingMonth("2027-01-01",-1).days[0],"2026-12-01");
  assert.equal(bookingMonth("2026-12-31",1).end,"2027-02-01");
});
test("overnights clip at both month edges, exclude checkout, and share a lane unless overlapping", () => {
  const { days, end } = bookingMonth("2026-12-19",0);
  const rows = bookingLanes([
    bar("previous","2026-11-29","2026-12-02"),
    bar("arrival","2026-12-02","2026-12-04"),
    bar("same-type","2026-12-02","2026-12-03"),
    bar("next","2026-12-31","2027-01-02"),
    bar("outside","2026-11-29","2026-12-01"),
    bar("missing",null,"2026-12-04"),
    bar("reversed","2026-12-14","2026-12-12"),
  ],days,end);
  assert.equal(rows.length,2);
  assert.deepEqual(rows[0].map(s=>[s.item.id,s.from,s.to]),[["previous",0,1],["same-type",1,2],["next",30,31]]);
  assert.deepEqual(rows[1].map(s=>[s.item.id,s.from,s.to]),[["arrival",1,3]]);
});
test("rendered monthly table uses accessible headers, today's date and multiday reservation bars", () => {
  const Calendar = load("components/admin/HotelReservationCalendar.tsx").default;
  const html = renderToStaticMarkup(React.createElement(Calendar,{today:"2026-12-19",bookings:[
    bar("A","2026-12-18","2026-12-21"),
    bar("B","2026-12-18","2026-12-19",{label:"예약 대기",tone:"pending"}),
  ],onBooking(){}}));
  assert.match(html,/aria-current="date">19/);
  assert.match(html,/<td colSpan="3" class="hotel-month-span">/);
  assert.match(html,/rowSpan="2"/);
  assert.match(html,/aria-label="예시 고객 · 예약 대기 · 2026-12-18 → 2026-12-19"/);
  assert.match(html,/빈 칸은 판매 가능한 객실을 뜻하지 않아요/);
});
test("an empty month stays a dated grid, not a fabricated inventory row", () => {
  const Calendar=load("components/admin/HotelReservationCalendar.tsx").default;
  const html=renderToStaticMarkup(React.createElement(Calendar,{today:"2026-12-19",bookings:[],onBooking(){}}));
  assert.match(html,/이 달에 표시할 예약이 없습니다/);
  assert.doesNotMatch(html,/class="hotel-month-bar"/);
});
test("LIMEN displays independent nightly rates, reservation state, blocked days and the existing controls", () => {
  const rooms = {one:{open:true},two:{open:true}};
  const config = {rooms,open:true,autoSeasons:false,address:"",checkInTime:"15:00",checkOutTime:"11:00"};
  const booked = {id:"fake",code:"LM-TEST",room:"two",status:"requested",guest_name:"예시 고객",check_in:"2026-12-19",check_out:"2026-12-21",created_at:"2026-12-01T00:00:00Z",estimate:{}};
  const data = {today:"2026-12-19",config,days:[{day:"2026-12-19",room:"one",closed:true}],bookings:[booked],calendarBookings:[{...booked,nights:["2026-12-19","2026-12-20"]}],chart:{one:{"2026-12-19":{price:200000,rate:"custom"}},two:{}},events:[],seasonGuide:[],pay:false};
  let call=0;
  const Admin = load("components/limen/Admin.tsx",{react:{...React,useState(initial){const value=[data,config][call++] ?? initial;return [value,()=>{}];},useMemo:fn=>fn(),useEffect:()=>{},useCallback:fn=>fn,useRef:initial=>({current:initial})}}).default;
  const html=renderToStaticMarkup(React.createElement(Admin));
  assert.ok(html.indexOf("예약 달력") < html.indexOf("예약 목록 · 처리"));
  assert.match(html,/원룸 1박 요금/);
  assert.match(html,/>20\*<\/td>/);
  assert.match(html,/data-tone="requested"/);
  assert.match(html,/aria-label="원룸 · 2026-12-19 · 운영 차단"/);
  assert.match(html,/예약 닫기/);
  assert.match(html,/id="limen-booking-fake"/);
});

test("LIMEN booking inspection clears a stale date edit but permits an intentional cross-month range", async t => {
  const rooms = {one:{open:true},two:{open:true}};
  const config = {rooms,open:true,autoSeasons:false,address:"",checkInTime:"15:00",checkOutTime:"11:00"};
  const booking = {id:"jan",code:"LM-TEST",room:"two",status:"confirmed",guest_name:"예시 고객",check_in:"2027-01-02",check_out:"2027-01-03",created_at:"2026-12-01T00:00:00Z",estimate:{}};
  const data = {today:"2026-12-19",config,days:[],bookings:[],calendarBookings:[{...booking,nights:["2027-01-02"]}],chart:{one:{},two:{}},events:[],seasonGuide:[],pay:false};
  let cursor = 0;
  const state = [data, config], writes = [];
  const fakeFetch = async (url, options) => {
    if (options?.method === "POST") writes.push(JSON.parse(options.body));
    return {ok:true,json:async()=>data};
  };
  t.mock.method(global, "fetch", fakeFetch);
  const Admin = load("components/limen/Admin.tsx", {react:{...React,
    useState(initial){const i=cursor++;if (!(i in state)) state[i]=initial;return [state[i],value=>{state[i]=typeof value==="function"?value(state[i]):value;}];},
    useMemo:fn=>fn(),useEffect:()=>{},useCallback:fn=>fn,useRef:initial=>({current:initial})
  }}).default;
  const render=()=>{cursor=0;return Admin();};
  const find=(tree,predicate)=>{
    if(Array.isArray(tree)){for(const child of tree){const match=find(child,predicate);if(match)return match;}return null;}
    if(!React.isValidElement(tree))return null;
    return predicate(tree)?tree:find(tree.props.children,predicate);
  };
  const button=(tree,label)=>find(tree,el=>el.type==="button"&&(el.props["aria-label"]===label||el.props.children===label));
  const click=(label)=>{const btn=button(render(),label);assert.ok(btn,label);btn.props.onClick();};
  click("원룸 · 2026-12-20 · 등록된 예약 표시 없음");
  click("다음 달");
  click("투룸 · 2027-01-02 · 예시 고객 · 예약 확정");
  const disabled=button(render(),"예약 닫기");
  assert.equal(disabled.props.disabled,true);
  disabled.props.onClick(); // Defense also holds if the handler is called directly.
  assert.equal(writes.length,0);
  const focused = [];
  const originalRaf = global.requestAnimationFrame, originalDocument = global.document;
  global.requestAnimationFrame = fn => fn();
  global.document = { getElementById(id) {
    assert.ok(find(render(), el => el.type === "tr" && el.props.id === id));
    return { focus: () => focused.push(id), scrollIntoView() {} };
  } };
  try { click("예약 목록에서 열기"); }
  finally { global.requestAnimationFrame = originalRaf; global.document = originalDocument; }
  assert.deepEqual(focused, ["limen-booking-jan"]);
  click("이전 달");
  click("원룸 · 2026-12-31 · 등록된 예약 표시 없음");
  click("다음 달");
  click("원룸 · 2027-01-01 · 등록된 예약 표시 없음");
  assert.match(renderToStaticMarkup(render()),/원룸 · 2026-12-31 ~ 2027-01-01 · 2일/);
  assert.equal(writes.length,0);
  click("예약 닫기");
  assert.deepEqual(writes,[{action:"days",rooms:["one"],start:"2026-12-31",end:"2027-01-01",closed:true,note:""}]);
});

test("LIMEN renders a hold outside recent history, excludes its checkout, and opens its original detail row", () => {
  const config = {rooms:{one:{open:true},two:{open:true}},open:true,autoSeasons:false,address:""};
  const older = {id:"older",code:"LM-OLDER",room:"two",status:"confirmed",guest_name:"이전 예약",check_in:"2026-12-31",check_out:"2027-01-02",nights:["2026-12-31","2027-01-01"],created_at:"2026-09-01T00:00:00Z",estimate:{},amount:null};
  const data = {today:"2026-12-19",config,days:[],bookings:[],calendarBookings:[older],chart:{one:{},two:{}},events:[],seasonGuide:[],pay:false};
  const states = {0:data,1:config,5:"all",7:1,10:"older"};
  let call=0;
  const Admin = load("components/limen/Admin.tsx",{react:{...React,useState(initial){return [states[call++] ?? initial,()=>{}];},useMemo:fn=>fn(),useEffect:()=>{},useCallback:fn=>fn,useRef:initial=>({current:initial})}}).default;
  const html=renderToStaticMarkup(React.createElement(Admin));
  assert.match(html,/aria-label="투룸 · 2027-01-01 · 이전 예약 · 예약 확정"/);
  assert.match(html,/aria-label="투룸 · 2027-01-02 · 등록된 예약 표시 없음"/);
  assert.match(html,/예약 목록에서 열기/);
  assert.match(html,/id="limen-booking-older"/);
  assert.match(html,/선택한 이전 예약을 목록 맨 위/);
});

test("LIMEN marks confirmed guest cancellation requests on both held nights and their preview, even outside recent history", () => {
  const config = {rooms:{one:{open:true},two:{open:true}},open:true,autoSeasons:false,address:""};
  const asked = {id:"asked",code:"LM-ASKED",room:"two",status:"confirmed",cancel_requested:true,guest_name:"취소 요청 고객",check_in:"2027-01-02",check_out:"2027-01-04",nights:["2027-01-02","2027-01-03"],created_at:"2026-09-01T00:00:00Z",estimate:{},amount:null};
  const confirmed = {...asked,id:"confirmed",room:"one",guest_name:"확정 고객",cancel_requested:false};
  const cancelling = {...asked,id:"cancelling",guest_name:"환불 확인 고객",status:"cancelling",nights:["2027-01-06"]};
  const cancelled = {...asked,id:"cancelled",guest_name:"취소 완료 고객",status:"cancelled",nights:[]};
  const moreRecent = Array.from({length:300},(_,i)=>({...cancelled,id:"newer-"+i,created_at:"2026-12-01T00:00:00Z"}));
  for (const bookings of [[...moreRecent.slice(1),asked],moreRecent]) {
    const data = {today:"2026-12-19",config,days:[],bookings,calendarBookings:[asked,confirmed,cancelling],chart:{one:{},two:{}},events:[],seasonGuide:[],pay:false};
    const states = {0:data,1:config,5:"requested",7:1,10:"asked"};
    let call=0;
    const Admin = load("components/limen/Admin.tsx",{react:{...React,useState(initial){return [states[call++] ?? initial,()=>{}];},useMemo:fn=>fn(),useEffect:()=>{},useCallback:fn=>fn,useRef:initial=>({current:initial})}}).default;
    const html=renderToStaticMarkup(React.createElement(Admin));
    for (const date of ["2027-01-02","2027-01-03"]) {
      const label = "투룸 · "+date+" · 취소 요청 고객 · 취소 요청 · 객실 유지 중";
      assert.ok(html.includes('aria-label="'+label+'"'));
    }
    assert.equal((html.match(/class="hotel-month-cell"[^>]+data-tone="cancel-requested"[^>]*><span[^>]*>취소<br\/>요청/g) || []).length,2);
    assert.match(html,/2027-01-02 → 2027-01-04 · 취소 요청 · 객실 유지 중/);
    assert.match(html,/aria-label="투룸 · 2027-01-04 · 등록된 예약 표시 없음"/);
    assert.match(html,/aria-label="원룸 · 2027-01-02 · 확정 고객 · 예약 확정"/);
    assert.match(html,/aria-label="투룸 · 2027-01-06 · 환불 확인 고객 · 환불 확인 중"/);
    assert.doesNotMatch(html,/취소 완료 고객/);
    assert.match(html,/상단 건수·알림은 최근 등록 예약 300건 기준/);
  }
});

test("LIMEN separates save success, unknown POST, and read-only refresh recovery", async t => {
  const config = {rooms:{one:{open:true},two:{open:true}},open:true,autoSeasons:false};
  const draft = {id:"demo",code:"LM-TEST",room:"two",status:"requested",guest_name:"예시 고객",check_in:"2026-12-19",check_out:"2026-12-20",created_at:"2026-12-01T00:00:00Z",estimate:{},amount:null};
  const base = {today:"2026-12-19",config,days:[],bookings:[draft],chart:{one:{},two:{}},events:[],seasonGuide:[],pay:false};
  const fill = booking => ({...base,bookings:[booking],calendarBookings:[{...booking,nights:[booking.check_in]}]});
  const ok = body => ({ok:true,status:200,json:async()=>body});
  const fail = status => ({ok:false,status,json:async()=>({error:"요청이 거절됐습니다."})});
  t.mock.method(global, "fetch", async (_url, options) => {
    const next = queue.shift();
    assert.ok(next,"unexpected request");
    assert.equal(options.method ?? "GET", next[0]);
    if (next[0] === "POST") posts.push(JSON.parse(options.body));
    if (next[1] instanceof Error) throw next[1];
    return next[1];
  });
  const oldWindow = global.window;
  global.window = {confirm:()=>true,prompt:()=>""};
  let queue, posts;
  try {
    for (const [name, mutation, after] of [
      ["legacy", ok({id:draft.id}), ok({...base,bookings:[{...draft,status:"confirmed"}]})],
      ["refresh outage", ok({id:draft.id}), fail(503)],
      ["POST rejected", fail(400), undefined],
      ["POST unknown", new Error("connection lost"), undefined],
      ["current", ok({id:draft.id}), ok(fill({...draft,status:"confirmed"}))]
    ]) {
      let cursor=0;
      const state=[fill(draft),config], ref={current:false};
      posts=[]; queue=[["POST",mutation],...(after?[["GET",after]]:[])];
      const Admin=load("components/limen/Admin.tsx",{react:{...React,
        useState(initial){const i=cursor++;if(!(i in state))state[i]=initial;return [state[i],v=>{state[i]=typeof v==="function"?v(state[i]):v;}];},
        useMemo:fn=>fn(),useEffect:()=>{},useCallback:fn=>fn,useRef:()=>ref
      }}).default;
      const render=()=>{cursor=0;return Admin();};
      const find=(tree,label)=>{
        if(Array.isArray(tree))return tree.map(x=>find(x,label)).find(Boolean);
        if(!React.isValidElement(tree))return;
        if(tree.type==="button"&&tree.props.children===label)return tree;
        return find(tree.props.children,label);
      };
      const html=()=>renderToStaticMarkup(render());
      const confirm=find(render(),"확정");
      // First "확정" is the list filter, so select the row's button by its class.
      const buttonIn=(tree,label,cls)=>{
        if(Array.isArray(tree))return tree.map(x=>buttonIn(x,label,cls)).find(Boolean);
        if(!React.isValidElement(tree))return;
        if(tree.type==="button"&&tree.props.children===label&&tree.props.className?.includes(cls))return tree;
        return buttonIn(tree.props.children,label,cls);
      };
      assert.ok(confirm,name);
      buttonIn(render(),"확정","bg-green-800").props.onClick();
      await new Promise(setImmediate);
      assert.equal(posts.length,1,name);
      assert.equal(queue.length,0,name);
      if (name==="POST rejected") {
        assert.match(html(),/요청이 거절됐습니다/);
        assert.doesNotMatch(html(),/예약을 확정했습니다/);
        assert.equal(buttonIn(render(),"확정","bg-green-800").props.disabled,false);
      } else if (name==="refresh outage" || name==="POST unknown") {
        const result=html();
        assert.match(result,name==="refresh outage"?/서버 응답은 받았지만/:/처리 결과를 확인하지 못했습니다/);
        assert.equal(result.includes("예시 고객님 예약을 확정했습니다."),name==="refresh outage");
        assert.doesNotMatch(result,/hotel-month-grid/);
        const disabled=buttonIn(render(),"확정","bg-green-800");
        assert.equal(disabled.props.disabled,true);
        disabled.props.onClick();
        assert.equal(posts.length,1);
        queue.push(["GET",ok(fill({...draft,status:"confirmed"}))]);
        await find(render(),"목록 새로고침").props.onClick();
        assert.match(html(),/hotel-month-grid/);
        assert.doesNotMatch(html(),/불러오지 못했습니다|처리 결과를 확인하지 못했습니다/);
      } else {
        assert.match(html(),/예시 고객님 예약을 확정했습니다/);
        if (name==="legacy") {
          assert.match(html(),/예약 목록 · 처리/);
          assert.match(html(),/기본 설정 저장/);
          assert.doesNotMatch(html(),/hotel-month-grid/);
          queue.push(["GET",ok(fill({...draft,status:"confirmed"}))]);
          await find(render(),"달력 새로고침").props.onClick();
        }
        assert.match(html(),/hotel-month-grid/);
      }
      assert.equal(posts.length,1,name);
      assert.equal(queue.length,0,name);
    }
  } finally { global.window=oldWindow; }
});
