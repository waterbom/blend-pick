const {test}=require('node:test');const assert=require('node:assert/strict');const React=require('react');const {load}=require('./support/load.cjs');
function setup(){
 const state=[],effects=[];let cursor=0,quoteItems;
 const hookReact={...React,useState(initial){const i=cursor++;if(!(i in state))state[i]=typeof initial==='function'?initial():initial;return[state[i],v=>{state[i]=typeof v==='function'?v(state[i]):v;}];},useEffect(fn){effects.push(fn);}};
 const Editor=()=>null,Verify=()=>null,Consent=()=>null;const storage=new Map(),router={replace(){},push(){}};
 const original={window:global.window,sessionStorage:global.sessionStorage,fetch:global.fetch};
 const item={id:'line',product_id:'product',option_id:'opt',quantity:1,name:'검증 상품',price:12000,extra_price:12000};
 storage.set('cartCheckoutData',JSON.stringify({fromCart:false,items:[item],totalAmount:12000,shippingCost:3000}));
 storage.set('checkout-form:v1',JSON.stringify({at:Date.now(),form:{customerName:'검증 구매자',customerPhone:'01000000000',shippingZipcode:'12345',shippingAddress:'검증 주소',phoneVerified:true,privacyAgreed:true}}));
 global.window={location:{origin:'https://test.invalid'}};
 global.sessionStorage={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
 global.fetch=async(url,opts)=>{assert.equal(url,'/api/cart/resolve');return Response.json({items:JSON.parse(opts.body).items.map(i=>({...i,price:15000,extra_price:15000,availableOptions:[{id:'opt',name:'구성',value:'6팩',price:15000,stock:10}]}))});};
 const View=load('components/CartCheckoutClient.tsx',{'react':hookReact,'@/lib/use-meta-event':{useMetaEvent(){}},'next/navigation':{useRouter:()=>router},'@tosspayments/tosspayments-sdk':{loadTossPayments(){return {payment:()=>({requestPayment:async()=>{}})};}},'@/components/CheckoutItemEditor':Editor,'@/components/PhoneVerifyField':Verify,'@/components/PrivacyConsent':Consent,'@/components/AddressSearchButton':()=>null,'@/components/RollingWon':()=>null,'@/lib/use-shipping-quote':{useShippingQuote(items,zip,goods){quoteItems=items;return{ready:zip==='12345',quote:{goodsAmount:goods,totalAmount:goods+3000,shippingCost:3000,installationCost:0},error:'',refresh:async()=>({goodsAmount:goods,totalAmount:goods+3000,shippingCost:3000,installationCost:0})};}}}).default;
 const render=()=>{cursor=0;effects.length=0;return View({clientKey:'not-real',phoneVerifyRequired:true});};
 const walk=(node,pred)=>{if(!node||typeof node!=='object')return null;if(pred(node))return node;for(const child of React.Children.toArray(node.props?.children)){const found=walk(child,pred);if(found)return found;}return null;};
 const text=n=>n==null?'':typeof n==='string'||typeof n==='number'?String(n):React.Children.toArray(n.props?.children).map(text).join('');
 const findEditor=t=>walk(t,n=>n.type===Editor);
 const pay=t=>walk(t,n=>n.type==='button'&&text(n).endsWith('결제하기'));
 return{render,effects,storage,walk,text,findEditor,pay,Verify,Consent,quoteItems:()=>quoteItems,async init(){render();effects[0]();await new Promise(setImmediate);await new Promise(setImmediate);},close(){Object.assign(global,original);}};
}
test('checkout restores input but resets phone verification and consent',async()=>{const f=setup();try{await f.init();const t=f.render();assert.equal(f.walk(t,n=>n.props?.name==='customerName').props.value,'검증 구매자');assert.equal(f.walk(t,n=>n.type===f.Verify).props.verified,false);assert.equal(f.walk(t,n=>n.type===f.Consent).props.checked,false);}finally{f.close();}});
test('pending option edits block payment until applied; successful edit persists canonical price and quantity',async()=>{const f=setup();try{await f.init();let t=f.render();assert.equal(f.pay(t).props.disabled,false);f.findEditor(t).props.onDirty(true);t=f.render();assert.equal(f.pay(t).props.disabled,true);await f.findEditor(t).props.onApply('opt',2);t=f.render();assert.equal(f.pay(t).props.disabled,false);const d=JSON.parse(f.storage.get('cartCheckoutData'));assert.equal(d.items[0].quantity,2);assert.equal(d.items[0].extra_price,15000);assert.equal(d.fromCart,false);assert.equal(f.quoteItems()[0].quantity,2);}finally{f.close();}});
test('unavailable option preserves the last valid order and blocks payment',async()=>{const f=setup();try{await f.init();global.fetch=async()=>Response.json({items:[{id:'line',unavailable:true}]});await f.findEditor(f.render()).props.onApply('bad',99);const t=f.render();assert.equal(f.pay(t).props.disabled,true);assert.equal(JSON.parse(f.storage.get('cartCheckoutData')).items[0].quantity,1);assert.match(f.text(t),/판매 상태와 수량/);}finally{f.close();}});
test('changing phone invalidates verification and same-as-buyer stays synchronized',async()=>{const f=setup();try{await f.init();let t=f.render();f.walk(t,n=>n.type===f.Verify).props.onVerified();f.walk(f.render(),n=>n.props?.name==='sameAsBuyer').props.onChange({target:{name:'sameAsBuyer',type:'checkbox',checked:true}});f.walk(f.render(),n=>n.props?.name==='customerPhone').props.onChange({target:{name:'customerPhone',type:'text',value:'01011112222'}});t=f.render();assert.equal(f.walk(t,n=>n.type===f.Verify).props.verified,false);assert.equal(f.walk(t,n=>n.props?.name==='shippingPhone').props.value,'01011112222');}finally{f.close();}});
test('draft persistence excludes verification and consent state',async()=>{const f=setup();try{await f.init();f.render();f.effects[1]();const d=JSON.parse(f.storage.get('checkout-form:v1'));assert.equal(d.form.customerName,'검증 구매자');assert.equal(d.form.phoneVerified,undefined);assert.equal(d.form.privacyAgreed,undefined);}finally{f.close();}});
function addressFixture(fail=false){
 const values=[],effects=[];let cursor=0,options,embedded=false;
 const react={...React,useState(v){const i=cursor++;if(!(i in values))values[i]=v;return[values[i],n=>{values[i]=typeof n==='function'?n(values[i]):n;}];},useRef(){const i=cursor++;if(!(i in values))values[i]={current:{replaceChildren(){},focus(){}}};return values[i];},useEffect(fn){effects.push(fn);}};
 const original={window:global.window,document:global.document};const selected=[];
 global.window=fail?{}:{kakao:{Postcode:class{constructor(o){options=o;}embed(){embedded=true;}}}};
 global.document={createElement:()=>({remove(){}}),head:{appendChild(script){script.onerror();}}};
 const View=load('components/AddressSearchButton.tsx',{'react':react}).default;
 const render=()=>{cursor=0;effects.length=0;return View({onSelect:(...v)=>selected.push(v)});};
 const nodes=n=>!n||typeof n!=='object'?[]:[n,...React.Children.toArray(n.props?.children).flatMap(nodes)];
 const text=n=>n==null?'':typeof n==='string'?n:React.Children.toArray(n.props?.children).map(text).join('');
 return{render,nodes,text,selected,options:()=>options,embedded:()=>embedded,async open(){nodes(render()).find(n=>n.type==='button').props.onClick();render();effects[0]();await new Promise(setImmediate);},close(){Object.assign(global,original);}};
}
test('address lookup embeds in the page and returns the full postcode including leading zero',async()=>{const f=addressFixture();try{await f.open();assert.equal(f.embedded(),true);f.options().oncomplete({zonecode:'01234',userSelectedType:'R',roadAddress:'검증 도로명 주소',jibunAddress:'지번'});assert.deepEqual(f.selected,[['01234','검증 도로명 주소']]);assert.equal(f.nodes(f.render()).some(n=>n.type==='section'),false);}finally{f.close();}});
test('address provider load failure displays a retry action instead of silently doing nothing',async()=>{const f=addressFixture(true);try{await f.open();const t=f.render();assert.ok(f.nodes(t).some(n=>n.props?.role==='alert'));assert.match(f.text(t),/다시 시도/);}finally{f.close();}});

const ship = load('lib/requested-ship-date.ts');
test('ship date uses Korea time and respects the latest scheduled item', () => {
 const now=Date.parse('2026-12-08T15:00:00Z');
 assert.equal(ship.earliestShipDate([],now),'2026-12-09');
 assert.equal(ship.earliestShipDate([],now,'sanjipick'),'2026-12-11');
 assert.equal(ship.earliestShipDate([{product_id:'279c7e60-8615-427d-8b3d-a0c93308697e'}],Date.parse('2026-12-11T15:00:00Z'),'sanjipick'),'2026-12-14');
 assert.ok(ship.shipDateError('2026-12-10',ship.earliestShipDate([],now,'sanjipick')));
 assert.equal(ship.shipDateError('2026-12-11',ship.earliestShipDate([],now,'sanjipick')),'');
 for(const date of ['2026-12-12','2026-12-13']){
  assert.ok(ship.shipDateError(date,'2026-12-11',true));
  assert.equal(ship.shipDateError(date,'2026-12-11',false),'');
 }
 assert.equal(ship.shipDateError('2026-12-14','2026-12-11',true),'');
 const items=[{expected_ship_date:'2026-12-12'},{expected_ship_date:'2026-12-10'},{is_addon:true,expected_ship_date:'2026-12-15'}];
 const min=ship.earliestShipDate(items,now);
 assert.equal(min,'2026-12-12');
 for(const value of ['',min,'2027-01-01'])assert.equal(ship.shipDateError(value,min),'');
 for(const value of ['2026-12-11','2027-02-29','invalid'])assert.ok(ship.shipDateError(value,min));
 assert.equal(ship.shippingMemoWithDate('문 앞에 놔주세요',''),'문 앞에 놔주세요');
 assert.equal(ship.shippingMemoWithDate('',min),'[희망 출고일 2026-12-12]');
});

test('checkout saves the requested date alongside a separate delivery note, only for matching products',async()=>{
 const f=setup();
 try{
  await f.init();
  const dateField=()=>f.walk(f.render(),n=>typeof n.props?.min==='string' && n.props?.onChange);
  const change=(name,value)=>f.walk(f.render(),n=>n.props?.name===name).props.onChange({target:{name,value,type:'text'}});
  change('customerName','검증자');
  f.walk(f.render(),n=>n.type===f.Verify).props.onVerified();
  f.walk(f.render(),n=>n.type===f.Consent).props.onChange(true);
  f.walk(f.render(),n=>n.props?.options?.some?.(o=>o.value==='문 앞에 놔주세요')).props.onChange('문 앞에 놔주세요');
  dateField().props.onChange('2099-12-12');
  f.render(); f.effects[1]();
  await f.pay(f.render()).props.onClick();
  const order=JSON.parse(f.storage.get('cartCheckoutData'));
  assert.equal(order.shippingMemo,'[희망 출고일 2099-12-12] 문 앞에 놔주세요');
  await f.init();
  assert.equal(dateField().props.value,'2099-12-12');
  order.items[0].product_id='other-product';
  f.storage.set('cartCheckoutData',JSON.stringify(order));
  await f.init();
  assert.equal(dateField().props.value,'');
  assert.equal(f.walk(f.render(),n=>n.props?.name==='shippingMemo').props.value,'문 앞에 놔주세요');
 }finally{f.close();}
});

test('mixed orders keep optional requests separate from scheduled items',async()=>{
 const f=setup();
 try{
  const order=JSON.parse(f.storage.get('cartCheckoutData'));
  const dated={...order.items[0],id:'dated',product_id:'dated',name:'예약 상품',ship_date:'2099-12-30',expected_ship_date:'2099-12-30'};
  order.items.push(dated);
  f.storage.set('cartCheckoutData',JSON.stringify(order));
  await f.init();
  const dateField=()=>f.walk(f.render(),n=>typeof n.props?.min==='string' && n.props?.onChange);
  assert.deepEqual(dateField().props.appliesTo,['검증 상품']);
  assert.ok(dateField().props.min<'2099-12-30');
  const memo=ship.shippingMemoWithDate('문 앞','2099-12-20',true);
  assert.equal(ship.deliveryMemoForLine(memo,true),'문 앞');
  assert.equal(ship.deliveryMemoForLine(memo,false),'[희망 출고일 2099-12-20 · 출고일 미지정 상품만] 문 앞');
  order.items=[dated];
  f.storage.set('cartCheckoutData',JSON.stringify(order));
  await f.init();
  assert.equal(dateField(),null);
 }finally{f.close();}
});

test('Sanjipick picker renders only eligible days and preserves weekday columns across months',()=>{
 const state=[];let cursor=0,selected='';
 const hooks={...React,useState(initial){const i=cursor++;return [state[i]??initial,v=>{state[i]=v;}];},useRef:()=>({current:null})};
 const View=load('components/RequestedShipDate.tsx',{react:hooks}).default;
 const nodes=n=>!React.isValidElement(n)?[]:[n,...React.Children.toArray(n.props.children).flatMap(nodes)];
 const props={weekdaysOnly:true,value:'',min:'2026-12-11',error:'',onChange:v=>selected=v};
 const picker=nodes(View({...props,hideUnavailableDays:true})).find(n=>typeof n.type==='function');
 const render=()=>{cursor=0;return nodes(picker.type(picker.props));};
 const byLabel=label=>render().find(n=>n.props['aria-label']===label);
 render().find(n=>n.props.id==='requested-ship-date').props.onClick();
 assert.deepEqual(render().filter(n=>n.props['aria-pressed']!==undefined).map(n=>n.props.children),[11,14,15,16,17,18,21,22,23,24,25,28,29,30,31]);
 assert.equal(byLabel('2026년 12월 11일').props.style.gridColumnStart,6);
 assert.equal(byLabel('2026년 12월 14일').props.style.gridColumnStart,2);
 assert.equal(byLabel('이전 달').props.disabled,true);
 byLabel('다음 달').props.onClick();assert.ok(byLabel('2027년 1월 1일'));
 byLabel('이전 달').props.onClick();byLabel('2026년 12월 11일').props.onClick();
 assert.equal(selected,'2026-12-11');assert.equal(byLabel('희망 출고일 달력'),undefined);
 assert.ok(nodes(View(props)).some(n=>n.type==='input'&&n.props.type==='date'));
});
