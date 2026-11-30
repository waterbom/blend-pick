const OFFERS = Object.freeze({
 overnight: Object.freeze({id:'overnight',title:'파티룸 숙박',start:'14:30',end:'다음 날 10:30',duration:'20시간',from:870,to:2070,weekday:330000,weekend:390000}),
 daytime: Object.freeze({id:'daytime',title:'파티룸 데이타임',start:'11:00',end:'19:00',duration:'8시간',from:660,to:1140,weekday:250000,weekend:290000}),
 afternoon: Object.freeze({id:'afternoon',title:'파티룸 오후 타임',start:'14:30',end:'18:30',duration:'4시간',from:870,to:1110,weekday:180000,weekend:220000}),
 evening: Object.freeze({id:'evening',title:'파티룸 저녁 타임',start:'19:30',end:'23:30',duration:'4시간',from:1170,to:1410,weekday:230000,weekend:270000}),
});
const BASE_GUESTS=8,EXTRA_GUEST_FEE=20000,CLEANING_FEE=50000;
// Integer wall-clock minutes relative to a calendar-day epoch, not the server's local zone.
const dayStart=day=>Date.parse(day+'T00:00:00Z')/60000;
function partyInterval(day,offer){const start=dayStart(day);return {start:start+offer.from,end:start+offer.to};}
module.exports={OFFERS,BASE_GUESTS,EXTRA_GUEST_FEE,CLEANING_FEE,dayStart,partyInterval};
