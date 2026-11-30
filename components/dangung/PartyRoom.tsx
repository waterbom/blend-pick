import styles from './PartyRoom.module.css';
import { OFFERS } from '@/lib/dangung-party-offers.cjs';
import PartyBooking from '@/components/dangung/PartyBooking';

const won = (price: number) => `${price.toLocaleString('ko-KR')}원`;

const {overnight,daytime,afternoon,evening}=OFFERS;
type Offer=(typeof OFFERS)[keyof typeof OFFERS];
type PartyRoomProps = {
  contact: string;
  dayOffers: 'daytime' | 'four-hour' | 'both';
  daytimeCleaning: boolean;
};

function PartyRoomOffer({ offer, cleaning }: { offer: Offer; cleaning: boolean }) {
  return <li className={styles.offer}>
    <h3>{offer.title}</h3>
    <p className={styles.time}>{offer.start} ~ {offer.end} <span>· {offer.duration}</span></p>
    <dl className={styles.rates}>
      <div><dt>평일</dt><dd>{won(offer.weekday)}</dd></div>
      <div><dt>주말</dt><dd>{won(offer.weekend)}</dd></div>
    </dl>
    {cleaning && <p className={styles.charge}>청소비 {won(50_000)} 별도</p>}
  </li>;
}

export default function PartyRoom({ contact, dayOffers, daytimeCleaning }: PartyRoomProps) {
  const showDaytime = dayOffers !== 'four-hour';
  const offers = [overnight, ...(showDaytime ? [daytime] : []), ...(dayOffers !== 'daytime' ? [afternoon, evening] : [])];
  return <section className="dgs-section" id="party-room" aria-labelledby="party-room-title">
    <div className="dgs-section-heading"><div><span className="dgs-kicker">PARTY ROOM</span><h2 id="party-room-title">파티룸 이용 안내</h2></div><span className="dgs-small">독채와 별도 예약</span></div>
    <p className={styles.intro}>기준 8인, 초과 인원 1인당 {won(20_000)}이 추가됩니다.</p>
    <ul className={styles.offers}>{offers.map(offer => <PartyRoomOffer key={offer.id} offer={offer} cleaning={offer === daytime ? daytimeCleaning : true}/>)}</ul>
    {showDaytime && <div className={styles.notice}>
      <h3>데이타임 연장·퇴실 안내</h3>
      <ul>
        <li>19:00 이후 연장을 원하시면 사전에 가능 여부를 문의해 주세요.</li>
        <li>연장요금은 시간당 {won(20_000)}이며 계좌이체로 납부합니다.</li>
        <li>퇴실 즉시 문자로 “퇴실했습니다”라고 알려주세요. 퇴실 문자가 없으면 예약 종료 후에도 이용 중인 것으로 보고 연장요금이 산정됩니다.</li>
      </ul>
    </div>}
    <div className={styles.booking}>
      <p>파티룸은 독채 숙박 예약과 별도입니다. 이용 가능 시간, 주말 요금 적용일, 최종 요금은 문의해 주세요.</p>
      <a className="dgs-room-select" href="#party-booking">파티룸 예약 <span aria-hidden="true">→</span></a>
    </div>
    <PartyBooking contact={contact}/>
  </section>;
}
