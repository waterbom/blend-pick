const {test}=require('node:test');
const assert=require('node:assert/strict');
const React=require('react');
const {renderToStaticMarkup}=require('react-dom/server');
const {load}=require('./support/load.cjs');
const PartyRoom=load('components/dangung/PartyRoom.tsx',{'./PartyRoom.module.css':{default:{}}}).default;
const render=(dayOffers,daytimeCleaning=false)=>renderToStaticMarkup(React.createElement(PartyRoom,{contact:'https://pf.kakao.com/_VyING/chat',dayOffers,daytimeCleaning}));
test('two proposed publication choices never accidentally mix the other time offers',()=>{
 const day=render('daytime'),short=render('four-hour');
 assert.match(day,/250,000원/);assert.match(day,/290,000원/);assert.match(day,/퇴실했습니다/);assert.doesNotMatch(day,/180,000원|230,000원/);
 assert.match(short,/180,000원/);assert.match(short,/270,000원/);assert.doesNotMatch(short,/250,000원|퇴실했습니다/);
});
test('full catalog supports separately labeling cleaning and does not start online booking',()=>{
 const html=render('both',true);
 for(const price of ['330,000원','390,000원','250,000원','290,000원','180,000원','220,000원','230,000원','270,000원'])assert.ok(html.includes(price),price);
 assert.equal((html.match(/<th scope="row">/g)||[]).length,4);
 assert.equal((html.match(/청소비/g)||[]).length,1);
 assert.match(html,/청소비<\/dt><dd>예약당 <strong>50,000원<\/strong> 별도<\/dd>/);
 assert.match(render('both'),/별도 \(숙박 · 오후 타임 · 저녁 타임 이용 시\)/);
 assert.match(render('daytime'),/별도 \(숙박 이용 시\)/);
 assert.doesNotMatch(render('four-hour'),/이용 시\)/);
 assert.doesNotMatch(html,/\/api\/dangung|type="submit"/);
});

test('checkout summary itemizes the once-per-reservation fee without rewriting legacy totals',()=>{
 const Summary=load('components/dangung/PaymentSummary.tsx').default;
 const legacy={checkIn:'2026-12-04',checkOut:'2026-12-05',guests:8,infants:0,nightly:[{day:'2026-12-04',price:350000,season:'일반'}],lodging:350000,extra:0,bbq:0,monitor:0,total:350000,depositAmount:100000};
 const old=renderToStaticMarkup(React.createElement(Summary,{quote:legacy}));
 assert.doesNotMatch(old,/청소비/);
 const html=renderToStaticMarkup(React.createElement(Summary,{quote:{...legacy,cleaning:50000,total:400000}}));
 assert.match(html,/청소비.*50,000원.*지금 결제할 금액.*400,000원/);
 assert.match(html,/시설 보증금 <b>100,000원/);
});
