import Link from "next/link";
import type { CSSProperties } from "react";
import { KAKAO_URL, srcSet, type StayConfig } from "@/components/limen/content";
import Clip from "@/components/vieum/Clip";
import Strip from "@/components/vieum/Strip";
import { BRAND, DAY_TO_NIGHT, ENDING, HOUSE, HOUSE_RULES, ITEMS, LOCATION, NIGHT, OPENING, YARD, type Shot } from "@/components/vieum/content";

// 븨움(VIEUM)의 서버 렌더 섹션들 — 하루가 낮에서 밤으로 지나가는 순서로 놓았다.
// 구도: 넓은 여백과 화면 끝까지 닿는 사진, 작은 글. 되풀이되는 모양은 실내 정원 벽의 곡선(해가 지나는 길)과 비어 있는 동그라미.
// 움직임은 Scenes.tsx 가 data-* 를 보고 붙인다. 스크립트가 없어도 모든 글과 사진이 보인다.
//   data-p      화면을 지나는 만큼 --p(0→1)를 받는다    data-in    화면에 들어오면 빛이 들듯 천천히 나타난다

export const Img = ({ shot: { photo, alt }, sizes, eager, className }: { shot: Shot; sizes: string; eager?: boolean; className?: string }) =>
  <img className={className} src={photo.src} srcSet={srcSet(photo)} sizes={sizes} alt={alt} width={photo.width} height={photo.height} loading={eager ? "eager" : "lazy"} fetchPriority={eager ? "high" : undefined} decoding="async" />;
const Lines = ({ lines }: { lines: string[] }) => <>{lines.map((line, i) => <span key={line} style={{ "--i": i } as CSSProperties}>{line}</span>)}</>;

export function DraftNotice() {
  return <p role="note" className="vu-draft">준비 중인 화면입니다. [대괄호]로 적힌 곳은 숙소 정보를 받으면 바뀝니다.</p>;
}

// 첫 장면 — 븨 와 움 사이를 비워 두고, 그 사이로 해가 지나간다
export function Hero() {
  const { day, night } = DAY_TO_NIGHT;
  return <header className="vu-hero" id="top" data-p="pin">
    <div className="vu-hero-stage">
      <div className="vu-hero-photo">
        <Img shot={day} sizes="(max-width: 899px) 100vw, 56vw" eager />
        <Img shot={night} sizes="(max-width: 899px) 100vw, 56vw" className="vu-hero-night" />
      </div>
      <span className="vu-sun" aria-hidden="true"><i /></span>
      <nav className="vu-top" aria-label={`${BRAND.name} 메뉴`}>
        <a href="#house">집</a><a href="#yard">마당</a><a href="#items">편의물품</a><a href="#reserve">예약</a><a href="#lookup">예약 조회</a>
      </nav>
      <h1 className="vu-name"><span className="vu-sr">{BRAND.name} {BRAND.nameEn}</span>{Array.from(BRAND.name).map(letter => <b key={letter} aria-hidden="true">{letter}</b>)}</h1>
      <div className="vu-hero-lines">
        <p><Lines lines={day.line} /></p>
        <p className="vu-hero-line-night"><Lines lines={night.line} /></p>
      </div>
      <p className="vu-hero-note">{BRAND.place}<br />{BRAND.summary}</p>
    </div>
  </header>;
}

export function Opening() {
  return <section className="vu-opening" data-p="pass" aria-label="소개">
    <svg viewBox="0 0 1440 760" preserveAspectRatio="none" aria-hidden="true"><path fill="none" stroke="#BA4C22" d="M-10 90C190 20 430 90 420 290S90 470 130 620s250 120 330 150" /></svg>
    <h2 data-in="lines"><Lines lines={OPENING.lines} /></h2>
    <p data-in>{OPENING.body}</p>
  </section>;
}

export function House() {
  return <section className="vu-house" id="house" aria-labelledby="vu-house-title">
    <h2 id="vu-house-title" data-in>{HOUSE.title}</h2>
    <Strip label="집 안 사진" count={HOUSE.items.length}>
      {HOUSE.items.map(item => <li key={item.title} data-size={item.size}>
        {item.clip ? <Clip {...item.clip} /> : item.shot && <Img shot={item.shot} sizes="(max-width: 899px) 80vw, 50vw" />}
        <h3>{item.title}</h3><p>{item.body}</p>
      </li>)}
    </Strip>
  </section>;
}

const Place = ({ title, body }: { title: string; body: string }) => <figcaption data-in><b>{title}</b>{body}</figcaption>;

export function Yard() {
  return <section className="vu-yard" id="yard" aria-labelledby="vu-yard-title">
    <figure className="vu-wide" data-p="pass"><div><Img shot={YARD.wide} sizes="100vw" /></div><figcaption>{YARD.wide.caption}</figcaption></figure>
    <h2 id="vu-yard-title" data-in>{YARD.title}</h2>
    <div className="vu-yard-map">
      <figure className="vu-y1"><Img shot={YARD.bath} sizes="(max-width: 899px) 92vw, 58vw" /><Place {...YARD.bath} /></figure>
      <figure className="vu-y2"><Clip {...YARD.clip} /></figure>
      <figure className="vu-y3"><Img shot={YARD.fire} sizes="(max-width: 899px) 78vw, 42vw" /><Place {...YARD.fire} /></figure>
      <figure className="vu-y4"><Img shot={YARD.pines} sizes="(max-width: 899px) 100vw, 50vw" /><Place {...YARD.pines} /></figure>
    </div>
  </section>;
}

export function Night() {
  return <section className="vu-night" id="night" aria-labelledby="vu-night-title">
    <span className="vu-dusk" aria-hidden="true" />
    <div className="vu-night-bath">
      <figure><Img shot={NIGHT.bath} sizes="(max-width: 899px) 100vw, 50vw" /><i aria-hidden="true" /><i aria-hidden="true" /></figure>
      <h2 id="vu-night-title" data-in="lines"><Lines lines={NIGHT.title} /></h2>
    </div>
    <div className="vu-night-row">
      <figure><Clip {...NIGHT.clip} /><Place {...NIGHT.clip} /></figure>
      <figure><Img shot={NIGHT.path} sizes="(max-width: 899px) 60vw, 30vw" /><Place {...NIGHT.path} /></figure>
      <figure><Img shot={NIGHT.shower} sizes="(max-width: 899px) 92vw, 36vw" /><Place {...NIGHT.shower} /></figure>
    </div>
  </section>;
}

// 비치된 편의물품 — 작은 사진에 이름만 붙인다
export function Items() {
  return <section className="vu-items" id="items" aria-labelledby="vu-items-title">
    <h2 id="vu-items-title">비치된 편의물품</h2>
    {ITEMS.map(group => <div key={group.group}>
      <h3>{group.group}</h3>
      <ul>{group.items.map(item => <li key={item.src}><img src={item.src} alt="" width={360} height={360} loading="lazy" decoding="async" /><span>{item.label}</span></li>)}</ul>
    </div>)}
  </section>;
}

export function Guide({ config, pay }: { config: StayConfig; pay: boolean }) {
  const rules = config.rules.split("\n").map(line => line.trim()).filter(Boolean);
  const kakao = <a href={KAKAO_URL} target="_blank" rel="noopener noreferrer">카카오 상담</a>;
  return <section className="vu-guide" id="guide" aria-labelledby="vu-guide-title">
    <div>
      <h2 id="vu-guide-title">머물기 전에</h2>
      <dl>
        <div><dt>체크인 · 체크아웃</dt><dd>{config.checkInTime || config.checkOutTime ? `${config.checkInTime || "별도 안내"} · ${config.checkOutTime || "별도 안내"}` : "예약이 확정되면 안내드립니다."}</dd></div>
        <div><dt>예약</dt><dd>{pay ? "날짜를 고르고 카드로 결제하면 바로 확정됩니다. 요금이 정해지지 않은 날짜는 신청을 받고 확인한 뒤 안내드립니다." : "날짜를 고르고 신청하시면 일정을 확인한 뒤 문자로 안내드립니다."}</dd></div>
        <div><dt>취소 · 환불</dt><dd><a href="#lookup">예약 조회</a>에서 요청해 주세요.{config.refundTerms && <details><summary>취소·환불 규정 보기</summary><p>{config.refundTerms}</p></details>}</dd></div>
        <div><dt>이용 안내</dt><dd><ul>{(rules.length ? rules : HOUSE_RULES).map(rule => <li key={rule}>{rule}</li>)}</ul></dd></div>
        <div><dt>문의</dt><dd>블랜드픽 {kakao}으로 {BRAND.name} 문의라고 말씀해 주세요.</dd></div>
      </dl>
    </div>
    <div id="location">
      <h2>{LOCATION.title}</h2>
      <p>{LOCATION.body}</p>
      <dl>
        <div><dt>주소</dt><dd>{config.address || <>{LOCATION.area}<small>상세 주소는 예약 확정 후 안내드립니다</small></>}</dd></div>
        {config.walkNote && <div><dt>오시는 길</dt><dd>{config.walkNote}</dd></div>}
        {config.parkingNote && <div><dt>주차</dt><dd>{config.parkingNote}</dd></div>}
      </dl>
      {config.mapUrl && <a className="vu-btn vu-btn-line" href={config.mapUrl} target="_blank" rel="noopener noreferrer">지도에서 보기</a>}
    </div>
  </section>;
}

export function Ending() {
  return <section className="vu-ending" aria-label="맺음">
    <Img shot={ENDING} sizes="(max-width: 899px) 100vw, 50vw" />
    <div>
      <p data-in="lines"><Lines lines={ENDING.lines} /></p>
      <a className="vu-btn" href="#reserve">비어 있는 날 보기</a>
      <small>블랜드픽에서 예약을 받는 숙소입니다. <Link href="/">블랜드픽 둘러보기</Link></small>
    </div>
  </section>;
}
