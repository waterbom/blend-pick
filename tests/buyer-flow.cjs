const {test}=require('node:test');
const assert=require('node:assert/strict');
const React=require('react');
const {renderToStaticMarkup}=require('react-dom/server');
const {load}=require('./support/load.cjs');
const {submitCartItems,optionText,internalReturnPath}=load('lib/buyer-flow.ts');
const payload=n=>({product_id:'product',option_id:String(n),quantity:1});
test('all writes must succeed before cart completion',async()=>{
 const r=await submitCartItems([payload(1),payload(2)],async()=>new Response('{}',{status:200}));
 assert.equal(r.completed,2);assert.equal(r.error,'');
});
for(const status of [400,403,409,500])test(`cart ${status} stops subsequent writes and reports failure`,async()=>{
 let calls=0;const r=await submitCartItems([payload(1),payload(2),payload(3)],async()=>new Response('{}',{status:++calls===1?200:status}));
 assert.equal(calls,2);assert.equal(r.completed,1);assert.ok(r.error);assert.equal(r.unauthorized,false);
});
test('expired login preserves knowledge of already completed items',async()=>{
 let calls=0;const r=await submitCartItems([payload(1),payload(2)],async()=>new Response('{}',{status:++calls===1?200:401}));
 assert.equal(r.completed,1);assert.equal(r.unauthorized,true);
});
test('uncertain network failure does not retry or claim success',async()=>{
 let calls=0;const r=await submitCartItems([payload(1),payload(2)],async()=>{calls++;throw Error('connection lost');});
 assert.equal(calls,1);assert.match(r.error,/중복/);assert.equal(r.completed,0);
});
test('duplicate and missing option names produce readable order summary',()=>{
 assert.equal(optionText(' 3kg ','3kg'),'3kg');assert.equal(optionText(null,'3kg'),'3kg');assert.equal(optionText('중량','3kg'),'중량: 3kg');
});
test('login return keeps product attribution but cannot leave this origin',()=>{
 const path='/products/123?inf=partner';assert.equal(internalReturnPath(path),path);
 for(const path of ['//evil.test','/\\evil.test','https://evil.test','/\nevil',null])assert.equal(internalReturnPath(path),'/');
});
test('refund delivery text reflects current product rule',()=>{
 const View=load('components/RefundPolicy.tsx').default;
 const html=renderToStaticMarkup(React.createElement(View,{shipping:'100,000원 이상 무료배송 (미만 3,500원)'}));
 assert.match(html,/미만 3,500원/);assert.doesNotMatch(html,/배송비: 무료/);
 assert.doesNotMatch(renderToStaticMarkup(React.createElement(View)),/배송비: 무료/);
});
test('checkout metadata separates the two brands',async()=>{
 for(const key of ['blendpick','sanjipick']){
 const page=load('app/cart/checkout/page.tsx',{'@/components/Header':()=>null,'@/components/CartCheckoutClient':()=>null,'@/lib/auth':{},'@/lib/sms':{},'@/lib/site-server':{currentSite:async()=>({key})}});
 const metadata=await page.generateMetadata();assert.equal(metadata.title.absolute,`주문 / 결제 · ${key==='sanjipick'?'산지픽':'블랜드픽'}`);assert.equal(metadata.robots.index,false);
 }
});

test('product heading uses KST closing dates and real sale/review states',()=>{
 const Heading=load('components/blend/ProductHeading.tsx',{'@/components/blend/ProductHeading.module.css':{}}).default;
 const props={name:'테스트 상품',brand:'테스트 브랜드',category:'생활',saleState:'open',saleStartMs:null,saleEndMs:Date.parse('2026-10-09T23:59:00+09:00'),nowMs:Date.parse('2026-10-06T01:00:00+09:00'),soldOut:false,reviewSummary:{total:7,average:4.5,distribution:[],photoCount:0}};
 const render=extra=>renderToStaticMarkup(React.createElement(Heading,{...props,...extra}));
 const active=render();assert.match(active,/마감 D-3/);assert.match(active,/공구 진행 중/);assert.match(active,/리뷰 7개/);assert.doesNotMatch(active,/승인됨|보는 중/);
 assert.match(render({nowMs:Date.parse('2026-10-09T00:01:00+09:00')}),/오늘 마감/);
 for(const [state,label] of [['upcoming','오픈 예정'],['ended','공구 마감']]){const html=render({saleState:state});assert.match(html,new RegExp(label));assert.doesNotMatch(html,/마감 D-|오늘 마감/);}
 const sold=render({soldOut:true});assert.match(sold,/품절/);assert.doesNotMatch(sold,/마감 D-/);
 assert.doesNotMatch(render({saleEndMs:null,reviewSummary:undefined}),/마감 D-|리뷰 7개/);
});

// Run the actual component event handlers with deterministic hook state, without a browser or production API.
function fixture() {
 const state=[], effects=[];let cursor=0;
 const pushes=[],storage=new Map();
 const hookReact={...React,useState(initial){const i=cursor++;if(!(i in state))state[i]=typeof initial==='function'?initial():initial;return [state[i],v=>{state[i]=typeof v==='function'?v(state[i]):v;}];},useEffect(fn){effects.push(fn);}};
 const DsSelect=()=>null;
 const View=load('components/ProductDetail.tsx',{'react':hookReact,'@/lib/use-meta-event':{useMetaEvent(){}},'@/components/SiteContext':{useSiteKey:()=> 'blendpick'},'@/lib/guest-cart':{addGuestItems:(site,items)=>storage.set('guest',JSON.stringify(items))},'next/navigation':{useRouter:()=>({push:p=>pushes.push(p)})},'@/components/DsSelect':DsSelect,'@/components/ReviewSection':()=>null,'@/components/RollingWon':()=>null,'@/components/blend/GroupbuyCalendar':()=>null,'@/components/blend/GroupbuyCalendar.module.css':{},'@/components/blend/ProductHeading.module.css':{}});
 const props={product:{id:'p1',name:'상품',price:24900,original_price:50000,stock:10,status:'active',shipping_type:'paid',shipping_cost:3500,free_shipping_threshold:null},images:[],options:[{id:'o1',name:'구성',value:'6팩',extra_price:25900,stock:5,is_active:true}],addons:[],addonMulti:false,reviews:[]};
 const original={window:global.window,sessionStorage:global.sessionStorage,fetch:global.fetch};
 global.window={location:{pathname:'/products/p1',search:'?inf=partner'},addEventListener(){},removeEventListener(){},scrollY:0};
 global.sessionStorage={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
 const render=()=>{cursor=0;effects.length=0;return View.default(props);};
 const walk=(node,predicate)=>{if(!node||typeof node!=='object')return null;if(predicate(node))return node;for(const child of React.Children.toArray(node.props?.children)){const match=walk(child,predicate);if(match)return match;}return null;};
 const textOf=node=>node==null?'':typeof node==='string'||typeof node==='number'?String(node):React.Children.toArray(node.props?.children).map(textOf).join('');
 const button=(tree,label)=>walk(tree,n=>n.type==='button'&&textOf(n)===label);
 return {props,storage,pushes,effects,render,walk,textOf,button,select(){walk(render(),n=>n.type===DsSelect).props.onChange('o1');},close(){Object.assign(global,original);}};
}
test('actual detail: failure shows error and never says added',async()=>{
 const f=fixture();try{f.select();global.fetch=async()=>new Response('{}',{status:500});await f.button(f.render(),'장바구니').props.onClick();const tree=f.render();assert.match(f.textOf(f.walk(tree,n=>n.props?.role==='alert')),/저장에 실패/);assert.doesNotMatch(f.textOf(tree),/장바구니에 담김/);}finally{f.close();}
});
test('actual detail: selected quantity and option reach checkout',()=>{
 const f=fixture();try{assert.equal(f.button(f.render(),'바로 구매').props.disabled,true);f.select();f.button(f.render(),'+').props.onClick();f.button(f.render(),'바로 구매').props.onClick();const data=JSON.parse(f.storage.get('cartCheckoutData'));assert.equal(data.items[0].quantity,2);assert.equal(data.items[0].option_id,'o1');assert.equal(data.totalAmount,51800);assert.equal(f.pushes.at(-1),'/cart/checkout');}finally{f.close();}
});
test('actual detail: a guest can save selected items without a login redirect',async()=>{
 const f=fixture();try{f.select();global.fetch=async()=>new Response('{}',{status:401});await f.button(f.render(),'장바구니').props.onClick();assert.equal(f.pushes.length,0);assert.equal(JSON.parse(f.storage.get('guest'))[0].option_id,'o1');assert.match(f.textOf(f.render()),/장바구니에 담김/);}finally{f.close();}
});
test('actual detail: restore uses current stock and removes unavailable options',()=>{
 const f=fixture();try{f.storage.set('purchase-resume:p1',JSON.stringify({at:Date.now(),quantity:1,lines:[{optionId:'o1',qty:99},{optionId:'removed',qty:1}]}));f.render();f.effects[0]();const tree=f.render();assert.match(f.textOf(tree),/선택한 상품을 복원/);f.button(tree,'바로 구매').props.onClick();const data=JSON.parse(f.storage.get('cartCheckoutData'));assert.equal(data.items.length,1);assert.equal(data.items[0].quantity,5);}finally{f.close();}
});
test('actual detail: expired purchase draft does not override current selection',()=>{
 const f=fixture();try{f.storage.set('purchase-resume:p1',JSON.stringify({at:Date.now()-3600000,lines:[{optionId:'o1',qty:1}]}));f.render();f.effects[0]();assert.equal(f.button(f.render(),'바로 구매').props.disabled,true);}finally{f.close();}
});
for(const scenario of [
 {name:'manual close without a schedule',product:{status:'ended'},schedule:{}},
 {name:'manual close before a future end date',product:{status:'ended'},schedule:{saleStartMs:Date.now()-60_000,saleEndMs:Date.now()+3600_000}},
 {name:'expired sale with active stock',product:{status:'active'},schedule:{saleEndMs:Date.now()-60_000}},
 {name:'sold out despite positive stock',product:{status:'soldout'},schedule:{}},
 {name:'zero stock',product:{stock:0},schedule:{}},
])test(`actual detail: ${scenario.name} blocks cart and checkout`,async()=>{
 const f=fixture();try{
  f.select();Object.assign(f.props.product,scenario.product);Object.assign(f.props,scenario.schedule);
  let requests=0;global.fetch=async()=>{requests++;throw Error('Closed product must not call the API');};
  const tree=f.render();const closed=scenario.product.status!=='soldout'&&scenario.product.stock!==0;
  const cart=f.button(tree,closed?'공구 마감':'품절');
  const buy=closed?f.button(tree,'마감된 공구예요'):f.walk(tree,n=>n.type==='button'&&n.props.className?.includes('text-center')&&f.textOf(n)==='품절');
  assert.equal(cart.props.disabled,true);assert.equal(buy.props.disabled,true);
  await cart.props.onClick();buy.props.onClick();
  assert.equal(requests,0);assert.equal(f.pushes.length,0);assert.equal(f.storage.size,0);
  if(closed){assert.equal(buy.props.style.background,'#9f3038');assert.match(f.textOf(tree),/상품 정보는 확인할 수 있지만 구매는 할 수 없어요/);}
 }finally{f.close();}
});
test('Sanji overview sorts purchasable grades by displayed price and preserves ties',()=>{
 const navigation={useRouter:()=>({push(){}})};
 const {SANJI_DEMO_PRODUCTS}=load('lib/sanji-demo.ts');const source=SANJI_DEMO_PRODUCTS[0];
 const View=load('components/sanji/SanjiSalesPage.tsx',{'next/navigation':navigation}).default;
 const options=Object.freeze([
  {id:'b',name:'고급형',value:'80% 내외',extra_price:47900,stock:10,is_active:true},
  {id:'c',name:'숨긴 등급',value:'판매중지',extra_price:1,stock:10,is_active:false},
  {id:'e',name:'기본형',value:'기본 구성',extra_price:null,stock:10,is_active:true},
  {id:'a',name:'실속형',value:'70% 내외',extra_price:38900,stock:10,is_active:true},
  {id:'d',name:'매진',value:'품절',extra_price:1,stock:0,is_active:true},
 ]);
 const html=renderToStaticMarkup(React.createElement(View,{product:{...source.product,id:'live',status:'active',stock:10,price:38900},images:[],options,reviews:{list:[],total:0,average:0},stats:{sold:0,buyers:0,rebuyers:0},others:[],influencerId:null,linkCode:null,kakaoUrl:'#',linkBase:''}));
 const rows=[...html.matchAll(/class="sp-option-row"><span class="sp-option-name"><span>([^<]+)<\/span>.*?<strong>([^<]+)<\/strong>/g)];
 assert.deepEqual(rows.map(([,label,price])=>[label,price]),[
  ['기본형: 기본 구성','38,900원'],['실속형: 70% 내외','38,900원'],['고급형: 80% 내외','47,900원'],
 ]);
});
test('Sanji shows one recommendation in the guide and purchase sheet without selecting or reordering options',()=>{
 const state=[];let cursor=0;
 const hookReact={...React,useRef:()=>({current:null}),useEffect(){},useState(initial){const i=cursor++;if(!(i in state))state[i]=typeof initial==='function'?initial():initial;return[state[i],v=>{state[i]=typeof v==='function'?v(state[i]):v;}];}};
 const View=load('components/sanji/SanjiSalesPage.tsx',{'react':hookReact,'@/lib/use-meta-event':{useMetaEvent(){}},'next/navigation':{useRouter:()=>({push(){}})}}).default;
 const {SANJI_DEMO_PRODUCTS}=load('lib/sanji-demo.ts');
 const options=[{id:'a',name:'규격',value:'3kg',extra_price:20000,stock:10,is_active:true},{id:'b',name:'규격',value:'5kg',extra_price:30000,stock:10,is_active:true},{id:'c',name:'규격',value:'10kg',extra_price:50000,stock:10,is_active:true},{id:'d',name:'규격',value:'20kg',extra_price:90000,stock:0,is_active:true}];
 const props={product:{...SANJI_DEMO_PRODUCTS[0].product,id:'live',status:'active',stock:10},images:[],options,recommendedOptionId:'b',reviews:{list:[],total:0,average:0},stats:{sold:0,buyers:0,rebuyers:0},others:[],influencerId:null,linkCode:null,kakaoUrl:'#',linkBase:''};
 const render=()=>{cursor=0;return View(props);};
 const walk=(node,predicate)=>{if(!node||typeof node!=='object')return null;if(predicate(node))return node;for(const child of React.Children.toArray(node.props?.children)){const match=walk(child,predicate);if(match)return match;}return null;};
 const html=()=>renderToStaticMarkup(render());
 const badges=s=>(s.match(/class="sp-recommended-option"/g)||[]).length;
 assert.equal(badges(html()),1);
 const tree=render();walk(tree,n=>n.type==='button'&&n.props.className==='sp-buy').props.onClick();
 let open=html();assert.equal(badges(open),2);assert.match(open,/실속 구성/);assert.doesNotMatch(open,/추천 구성|가장 많이 팔리는 구성|누적 판매 수량 기준|class="sp-opt on"/);
 assert.match(open,/>5kg<\/span><span class="sp-recommended-option">실속 구성/);
 assert.ok(open.indexOf('>3kg</span>')<open.indexOf('>5kg</span>'));
 const purchase=walk(render(),n=>n.type==='button'&&n.props.children==='바로 구매하기');assert.equal(purchase.props.disabled,true);
 for(const id of [null,'d','removed']){props.recommendedOptionId=id;assert.equal(badges(html()),0);}
 props.recommendedOptionId='b';assert.equal(badges(html()),2);
 walk(render(),n=>n.type==='button'&&n.props.className==='sp-gift').props.onClick();assert.equal(badges(html()),2);
 props.demo=true;assert.equal(badges(html()),0);
});
test('Sanji recommends the second most expensive available option at the current channel price',async()=>{
 const {SANJI_DEMO_PRODUCTS}=load('lib/sanji-demo.ts');
 const product={...SANJI_DEMO_PRODUCTS[0].product,id:'00000000-0000-4000-8000-000000000001',status:'active',stock:10,is_visible:true,link_code:null};
 const option=(id,price,extra={})=>({id,name:'규격',value:id,extra_price:price,stock:10,is_active:true,...extra});
 let options=[option('a',20000,{link_price:19000}),option('b',30000,{link_price:8000}),option('c',50000,{link_price:10000}),option('d',90000,{stock:0}),option('e',100000,{is_active:false})];
 const calls=[];
 const db={query:async(sql)=>{calls.push(sql);return{rows:sql.includes('FROM products_shop WHERE id')?[product]:sql.includes('FROM product_options')?options:sql.includes('SELECT COUNT(*)')?[{total:0,average:0}]:sql.includes('WITH bought')?[{buyers:0,sold:0,rebuyers:0}]:[]};}};
 const data=load('lib/sanji-data.ts',{'@/lib/db-shop':db,'@/lib/db':db});
 const page=await data.loadSanjiSalesPage(product.id);
 assert.equal(page.recommendedOptionId,'b');assert.deepEqual(page.options.map(o=>o.id),['a','b','c','d','e']);
 const count=calls.length;assert.equal(await data.loadSanjiSalesPage(product.id,undefined,'wrongcode'),null);assert.equal(calls.length,count+1);
 Object.assign(product,{link_code:'a'.repeat(32),link_start_at:new Date(Date.now()-60000).toISOString(),link_end_at:new Date(Date.now()+3600000).toISOString()});
 const linked=await data.loadSanjiSalesPage(product.id,undefined,product.link_code);
 assert.equal(linked.recommendedOptionId,'c');assert.deepEqual(linked.options.map(o=>o.id),['a','b','c']);
 options=[option('a',20000),option('b',50000),option('c',50000)];
 assert.equal((await data.loadSanjiSalesPage(product.id)).recommendedOptionId,'c');
 options=[option('a',20000),option('b',30000,{stock:-1})];
 assert.equal((await data.loadSanjiSalesPage(product.id)).recommendedOptionId,'a');
 for(const remaining of [[],[option('a',20000)],[option('a',20000),option('b',30000,{stock:0})]]){
  options=remaining;assert.equal((await data.loadSanjiSalesPage(product.id)).recommendedOptionId,null);
 }
});
test('Sanji new arrivals links to the full catalog on both supported path bases',()=>{
 const {SANJI_DEMO_CARDS}=load('lib/sanji-demo.ts');
 const View=load('components/sanji/SanjiHome.tsx',{'next/navigation':{useRouter:()=>({refresh(){}})}}).default;
 for(const linkBase of ['','/sanji']){
 const html=renderToStaticMarkup(React.createElement(View,{products:SANJI_DEMO_CARDS.map(p=>({...p,status:'active',stock:10})),reviews:[],linkBase,kakaoUrl:'#'}));
 assert.ok(html.includes(`href="${linkBase}/products">전체 보기`));
 }
});
