// 븨움(VIEUM)의 정의 — LIMEN과 같은 예약·결제 코드를 쓰고, 테이블·예약번호·쿠키는 따로 둔다. (운영 안내: docs/vieum.md)
//
// ★ [대괄호]로 적은 값과 null · 0 은 아직 받지 못한 정보다. 관리자 화면(/admin/vieum)에서 넣거나 여기 기본값을 바꾼 뒤 published 를 켠다.
// ★ table · codePrefixes · key 는 테이블을 한 번 만든 뒤에는 바꾸지 않는다.
const { createStay } = require('./limen-core.cjs');
const { createMessages } = require('./limen-messages.cjs');

const VIEUM = {
  published: false,            // false 인 동안 운영 사이트에서는 관리자에게만 보이고 예약 API 도 닫혀 있다
  key: 'vieum',
  name: '븨움',
  nameEn: 'VIEUM',
  path: '/hotel/vieum',
  adminPath: '/admin/vieum',
  cookie: 'vieum_guest',
  table: 'vieum',              // vieum_bookings, vieum_nights …
  codePrefixes: ['VU'],        // 예약번호 VU-XXXXXX
  roomNames: { house: '독채' }, // 사진으로는 집 한 채라 하나만 두었다. 객실을 나눠 받으면 여기에 더한다
  rooms: {
    // 인원과 요금을 받지 못했다: guests 0 = 화면에 [인원], 요금 null = '문의'. 인원을 넣기 전에는 관리자 설정이 저장되지 않는다.
    house: { open: false, guests: 0, weekday: null, friday: null, saturday: null, shoulder: null, peak: null },
  },
  config: {
    open: false,               // 예약 받지 않음 — 요금과 인원이 정해지면 관리자 화면에서 켠다
    payOnline: true,           // 블랜드픽에 연결된 토스페이먼츠를 그대로 쓴다 (요금이 모두 정해진 일정만 결제)
    autoSeasons: false,        // LIMEN 의 시즌 달력을 그대로 적용하지 않는다
    saleStart: '',             // 공구 판매 시작 (예: 2027-01-05T10:00). 비우면 제한 없음
    saleEnd: '',               // 공구 판매 종료
  },
};

module.exports = {
  VIEUM,
  vieumCore: createStay(VIEUM),
  vieumMessages: createMessages(VIEUM),
};
