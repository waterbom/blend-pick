import styles from './PartyRoom.module.css';
import { BASE_GUESTS, CLEANING_FEE, EXTRA_GUEST_FEE, OFFERS } from '@/lib/dangung-party-offers.cjs';

const won = (price: number) => `${price.toLocaleString('ko-KR')}원`;
const { overnight, daytime, afternoon, evening } = OFFERS;
const shortTitle = (offer: { title: string }) => offer.title.replace(/^파티룸 /, '');

type PartyRoomProps = {
  contact: string;
  dayOffers: 'daytime' | 'four-hour' | 'both';
  daytimeCleaning: boolean;
};

export default function PartyRoom({ contact, dayOffers, daytimeCleaning }: PartyRoomProps) {
  const showDaytime = dayOffers !== 'four-hour';
  const offers = [overnight, ...(showDaytime ? [daytime] : []), ...(dayOffers !== 'daytime' ? [afternoon, evening] : [])];
  const cleaningAppliesTo = showDaytime && !daytimeCleaning
    ? offers.filter(offer => offer !== daytime).map(shortTitle).join(' · ')
    : null;

  return <section className="dgs-section" id="party-room" aria-labelledby="party-room-title">
    <div className="dgs-section-heading">
      <div>
        <span className="dgs-kicker">PARTY ROOM</span>
        <h2 id="party-room-title">파티룸 이용 안내</h2>
        <p className={styles.intro}>독채와 별도로 예약하는 공간으로, <strong>하루 한 팀</strong>만 이용합니다.</p>
      </div>
    </div>

    <table className={styles.rates}>
      <caption>시간대별 이용 요금 <span>{BASE_GUESTS}인 기준</span></caption>
      <thead><tr><th scope="col">상품 · 이용 시간</th><th scope="col">평일</th><th scope="col">주말</th></tr></thead>
      <tbody>{offers.map(offer => <tr key={offer.id}>
        <th scope="row">
          <strong>{shortTitle(offer)}</strong> <span className={styles.duration}>{offer.duration}</span>
          <span className={styles.time}>{offer.start} ~ <span>{offer.end}</span></span>
        </th>
        <td>{won(offer.weekday)}</td>
        <td>{won(offer.weekend)}</td>
      </tr>)}</tbody>
    </table>
    <dl className={styles.fees}>
      <div><dt>추가 인원</dt><dd>{BASE_GUESTS}인 초과 시 1인당 <strong>{won(EXTRA_GUEST_FEE)}</strong></dd></div>
      <div><dt>청소비</dt><dd>예약당 <strong>{won(CLEANING_FEE)}</strong> 별도{cleaningAppliesTo && ` (${cleaningAppliesTo} 이용 시)`}</dd></div>
      <div><dt>바비큐</dt><dd>파티룸에는 바비큐 세팅이 제공되지 않습니다.</dd></div>
      <div><dt>식사 후 카페 할인</dt><dd>2026년 12월 31일까지 단궁곰탕 식사 영수증을 제시하면 카페 이용 시 50% 할인됩니다. 2027년 이용분의 할인율은 추후 안내합니다.</dd></div>
    </dl>

    {showDaytime && <div className={styles.notice}>
      <h3>데이타임 연장·퇴실 안내</h3>
      <dl>
        <div><dt>연장할 때</dt><dd>19:00 이후에도 이용하려면 미리 연장 가능 여부를 문의해 주세요. 연장 요금은 <strong>시간당 {won(20_000)}</strong>이며 계좌이체로 납부합니다.</dd></div>
        <div><dt>퇴실할 때</dt><dd>퇴실 즉시 <strong>“퇴실했습니다”</strong>라고 문자를 보내 주세요. 문자가 없으면 예약 종료 후에도 이용 중으로 간주해 연장 요금이 부과됩니다.</dd></div>
      </dl>
    </div>}

    <div className={styles.actions}>
      <a className={styles.reserve} href="#party-booking">파티룸 예약 <span aria-hidden="true">→</span></a>
      <a className="dgs-text-link" href={contact} target="_blank" rel="noopener noreferrer">파티룸 카카오 문의 ↗</a>
    </div>
  </section>;
}
