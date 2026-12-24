import Link from "next/link";
import type { CSSProperties } from "react";
import { DOOR_SIZES, KAKAO_URL, srcSet, type StayConfig } from "@/components/limen/content";
import { QuickBar } from "@/components/limen/Booking";
import Menu from "@/components/limen/Menu";
import { Icon, Label } from "@/components/limen/Sections";
import { BRAND, CLOSING, INTRO, ITEMS, LOCATION, OUTDOOR, PASSAGE, type Shot } from "@/components/vieum/content";

// 븨움(VIEUM)의 서버 렌더 섹션들 — 디자인 언어와 움직임(limen.css · Motion.tsx)은 LIMEN 과 같고, 문구·사진·배치는 이 숙소의 것이다 (vieum.css).
// 객실·요금, 공간 둘러보기, 달력 예약, 이용 안내는 LIMEN 의 컴포넌트를 이 숙소의 값으로 부른다 (app/hotel/vieum/page.tsx).

const delay = (i: number, key = "--i") => ({ [key]: i }) as CSSProperties;
const LINKS = [
  { href: "#outdoor", ko: "수영장·노천탕", en: "OUTDOOR" }, { href: "#rooms", ko: "객실·요금", en: "RATES" }, { href: "#space", ko: "공간 둘러보기", en: "SPACE" },
  { href: "#items", ko: "편의물품", en: "ITEMS" }, { href: "#location", ko: "위치", en: "LOCATION" }, { href: "#reserve", ko: "예약", en: "RESERVE" },
  { href: "#lookup", ko: "예약 조회", en: "MY BOOKING" }, { href: "#guide", ko: "이용 안내", en: "GUIDE" },
];
const Img = ({ shot: { photo, alt }, sizes, eager }: { shot: Shot; sizes: string; eager?: boolean }) =>
  <img src={photo.src} srcSet={srcSet(photo)} sizes={sizes} alt={alt} width={photo.width} height={photo.height} loading={eager ? "eager" : "lazy"} fetchPriority={eager ? "high" : undefined} decoding="async" />;

export function DraftNotice() {
  return <p role="note" className="vm-draft">준비 중인 화면입니다. [대괄호]로 적힌 곳은 숙소 정보를 받으면 바뀝니다.</p>;
}

export function Intro() {
  return <div className="lm-intro" aria-hidden="true">
    <span className="lm-intro-leaf" /><span className="lm-intro-leaf" />
    <div className="lm-intro-mark"><b>{BRAND.nameEn}</b><small>{BRAND.name}</small></div>
  </div>;
}

export function Header() {
  return <header className="lm-header" data-lm-header>
    <span className="lm-progress" aria-hidden="true" />
    <div className="lm-header-in">
      <a className="lm-wordmark" href="#top" aria-label={`${BRAND.name} 처음으로`}>{BRAND.nameEn}</a>
      <nav className="lm-nav" aria-label={`${BRAND.name} 메뉴`}>
        {LINKS.filter(link => !["#reserve", "#lookup"].includes(link.href)).map(link => <a key={link.href} href={link.href}>{link.ko}</a>)}
      </nav>
      <div className="lm-header-side">
        <a className="lm-header-link" href="#lookup">예약 조회</a>
        <a className="lm-pill" href="#reserve">예약하기</a>
        <Menu name={BRAND.nameEn} tagline={BRAND.subtitle} links={LINKS} />
      </div>
    </div>
  </header>;
}

export function Hero() {
  return <section className="lm-hero" id="top" aria-labelledby="lm-title">
    <div className="lm-hero-copy">
      <p className="lm-kicker lm-rise" style={delay(0, "--d")}>{BRAND.kind}<i aria-hidden="true" />{BRAND.place}</p>
      <h1 className="lm-hero-title" id="lm-title">
        <span className="lm-sr">{BRAND.name} {BRAND.nameEn}. </span>
        {BRAND.title.map((line, i) => <span className="lm-mask" key={line}><span style={delay(i, "--d")}>{line}</span></span>)}
      </h1>
      <p className="lm-hero-en lm-rise" style={delay(3, "--d")}>{BRAND.subtitle}</p>
      <div className="lm-rise lm-hero-quick" style={delay(4, "--d")}><QuickBar /></div>
    </div>
    <div className="lm-hero-visual">
      <figure className="lm-door lm-hero-door"><Img shot={BRAND.hero} sizes="(max-width: 959px) 440px, 32vw" eager /></figure>
    </div>
    <a className="lm-scroll" href="#stay"><span>SCROLL</span><i aria-hidden="true" /></a>
  </section>;
}

export function Snapshot() {
  return <section className="lm-section lm-snapshot" id="stay" aria-labelledby="lm-stay-title">
    <div className="lm-wrap lm-snapshot-grid">
      <div className="lm-snapshot-copy">
        <Label no="01">THE STAY</Label>
        <h2 className="lm-h2" id="lm-stay-title" data-reveal>{INTRO.title.map((line, i) => <span key={line}>{i > 0 && <br />}{line}</span>)}</h2>
        <p className="lm-lead" data-reveal>{INTRO.body}</p>
        <div className="lm-snapshot-links" data-reveal>
          <a className="lm-btn lm-btn-dark" href="#reserve">예약 가능한 날짜<Icon name="arrow" size={17} /></a>
          <a className="lm-btn lm-btn-line" href="#items">편의물품 보기</a>
        </div>
      </div>
      <div className="lm-snapshot-photos vm-snapshot-photos">
        {INTRO.photos.map(shot => <figure key={shot.label} data-reveal>
          <Img shot={shot} sizes="(max-width: 640px) 43vw, (max-width: 960px) 42vw, 24vw" />
          <figcaption>{shot.label}</figcaption>
        </figure>)}
      </div>
    </div>
  </section>;
}

// 바깥 공간 — 수영장·노천탕을 크게, 나머지를 나란히
export function Outdoor() {
  return <section className="lm-section vm-outdoor" id="outdoor" aria-labelledby="vm-outdoor-title">
    <div className="lm-wrap">
      <div className="lm-head">
        <Label no="—">OUTDOOR</Label>
        <h2 className="lm-h2" id="vm-outdoor-title" data-reveal>{OUTDOOR.title.map((line, i) => <span key={line}>{i > 0 && <br />}{line}</span>)}</h2>
      </div>
      <ul className="vm-outdoor-grid">
        {OUTDOOR.items.map((item, i) => <li key={item.title} data-reveal style={delay(i % 2)}>
          <figure><Img shot={item} sizes={i < 2 ? "(max-width: 767px) 92vw, 46vw" : "(max-width: 767px) 44vw, 23vw"} /></figure>
          <p className="lm-room-en">{item.en}</p>
          <h3>{item.title}</h3>
          <p>{item.body}</p>
        </li>)}
      </ul>
    </div>
  </section>;
}

// 비치된 편의물품 — 작은 사진에 이름만 붙인다
export function Items() {
  return <section className="lm-section vm-items" id="items" aria-labelledby="vm-items-title">
    <div className="lm-wrap">
      <div className="lm-head">
        <Label no="—">ITEMS</Label>
        <h2 className="lm-h3" id="vm-items-title" data-reveal>비치된 편의물품</h2>
        <p className="lm-fine" data-reveal>따로 챙기지 않으셔도 되는 것들입니다. 더 궁금한 것은 <a href={KAKAO_URL} target="_blank" rel="noopener noreferrer">카카오 상담</a>으로 물어봐 주세요.</p>
      </div>
      {ITEMS.map(group => <div className="vm-items-group" key={group.group} data-reveal>
        <h3>{group.group}</h3>
        <ul>{group.items.map(item => <li key={item.src}>
          <img src={item.src} alt="" width={360} height={360} loading="lazy" decoding="async" />
          <span>{item.label}</span>
        </li>)}</ul>
      </div>)}
    </div>
  </section>;
}

// 약도는 위치가 정해진 뒤에 그린다. 그 전에는 주소·지도 링크·주변 안내만 둔다.
export function Location({ config }: { config: StayConfig }) {
  return <section className="lm-section lm-location" id="location" aria-labelledby="lm-loc-title">
    <div className="lm-wrap">
      <div className="lm-loc-copy">
        <Label no="04">LOCATION</Label>
        <h2 className="lm-h2" id="lm-loc-title" data-reveal>{LOCATION.title}</h2>
        <p className="lm-lead" data-reveal>{LOCATION.body}</p>
        <dl className="lm-address" data-reveal>
          <div><dt><Icon name="pin" size={17} />주소</dt><dd>{config.address || <>{LOCATION.area}<small>상세 주소는 예약 확정 후 안내드립니다</small></>}</dd></div>
          {config.walkNote && <div><dt><Icon name="walk" size={17} />오시는 길</dt><dd>{config.walkNote}</dd></div>}
          {config.parkingNote && <div><dt><Icon name="car" size={17} />주차</dt><dd>{config.parkingNote}</dd></div>}
        </dl>
        {config.mapUrl && <div className="lm-map-links" data-reveal><a className="lm-btn lm-btn-light" href={config.mapUrl} target="_blank" rel="noopener noreferrer">지도에서 위치 보기<Icon name="arrow" size={16} /></a></div>}
      </div>
      {LOCATION.nearby.length > 0 && <ol className="lm-hood" aria-label="가까운 곳">
        {LOCATION.nearby.map((place, i) => <li key={place.title} data-reveal style={delay(i)}>
          <span>{String(i + 1).padStart(2, "0")}</span><h3>{place.title}</h3><p>{place.body}</p>
        </li>)}
      </ol>}
    </div>
  </section>;
}

// 문을 지나는 장면 — 스크롤하는 동안 화면이 고정되고 가운데 문이 열린다
export function Passage() {
  return <section className="lm-passage" data-scene aria-label="마당의 디딤돌을 지나는 장면">
    <div className="lm-passage-stage">
      <figure className="lm-passage-door"><Img shot={PASSAGE} sizes={DOOR_SIZES} /></figure>
      <p className="lm-passage-text">{PASSAGE.lines.map((line, i) => <span key={line} style={delay(i)}>{line}</span>)}</p>
      <span className="lm-passage-sill" aria-hidden="true" />
    </div>
  </section>;
}

export function Closing() {
  return <section className="lm-closing" aria-label={`${BRAND.name} 맺음`}>
    <div className="lm-wrap lm-closing-grid">
      <figure className="lm-door lm-closing-door" data-reveal="door"><img src={CLOSING.photo.src} srcSet={srcSet(CLOSING.photo)} sizes={DOOR_SIZES} alt={CLOSING.alt} width={CLOSING.photo.width} height={CLOSING.photo.height} loading="lazy" decoding="async" data-parallax="-0.05" /></figure>
      <div className="lm-closing-copy">
        <h2 data-reveal>{CLOSING.lines.map(line => <span key={line}>{line}</span>)}</h2>
        <a className="lm-btn lm-btn-light lm-btn-lg" href="#reserve" data-reveal>예약 가능한 날짜 보기<Icon name="arrow" size={18} /></a>
      </div>
    </div>
    <div className="lm-wrap lm-closing-foot">
      <p className="lm-closing-sign" data-reveal><b>{BRAND.nameEn}</b><span>{BRAND.subtitle}</span></p>
      <p className="lm-closing-by" data-reveal>블랜드픽에서 예약을 받는 숙소입니다. <Link href="/">블랜드픽 둘러보기 ↗</Link></p>
    </div>
  </section>;
}
