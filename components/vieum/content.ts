// 븨움(VIEUM) 페이지 콘텐츠 — 문구·사진은 여기만 고치면 화면에 반영된다. 이름·요금·인원의 기본값은 lib/vieum.cjs 에 있다.
//
// ★ 설명은 받은 사진(2026-12)에 보이는 것만 적었다. 치수·거리·인원·운영 시간처럼 사진으로 알 수 없는 것은 적지 않는다.
// ★ [대괄호]는 아직 받지 못한 정보다. 모두 바꾼 뒤에 공개한다 — tests/vieum.cjs 가 공개 상태(published)에서 하나라도 남아 있으면 실패한다.
// ★ 이 파일은 서버에서만 읽는다 (예약 정의가 node 모듈을 쓴다). "use client" 화면에는 필요한 값만 넘긴다.
// ★ 제목(명조)에 새 글자를 쓰면 글꼴을 다시 만든다 (components/vieum/fonts/README.md). 빠진 글자는 시험이 알려 준다.
import type { Photo, StaySite } from "@/components/limen/content";
import { VIEUM } from "@/lib/vieum.cjs";

// 사진: public/hotel/vieum/이름.webp 와 작은 사진(이름-sm.webp). [큰 사진 너비, 높이, 작은 사진 너비]
// 숫자는 실제 파일 크기와 같아야 한다 (tests/vieum.cjs 가 확인한다).
export const PHOTO_SIZES = {
  "bath-pavilion": [1600, 1200, 800],
  "bedroom": [1600, 1200, 800],
  "dining": [1600, 1200, 800],
  "entrance": [1600, 1200, 800],
  "fire-pit": [800, 601, 520],
  "garden-path": [800, 1067, 520],
  "indoor-garden": [1080, 1439, 520],
  "kitchen": [1600, 1200, 800],
  "living-hall": [1600, 1200, 800],
  "living": [800, 1067, 520],
  "outdoor-bath-night": [900, 1200, 520],
  "outdoor-bath": [1600, 1200, 800],
  "outdoor-shower": [800, 601, 520],
  "pines": [1600, 1200, 800],
  "pool-day": [1600, 1200, 800],
  "pool-day-tall": [1080, 1440, 520],
  "pool-night": [1080, 1440, 520],
  "sign": [900, 1200, 520],
  "washbasin": [1600, 1200, 800],
} as const;
export type PhotoName = keyof typeof PHOTO_SIZES;
export type Shot = { photo: Photo & { width: number; height: number }; alt: string };
const shot = (name: PhotoName, alt: string): Shot => {
  const [width, height, smallWidth] = PHOTO_SIZES[name];
  return { photo: { src: `${VIEUM.path}/${name}.webp`, small: `${VIEUM.path}/${name}-sm.webp`, width, height, smallWidth }, alt };
};
// 짧은 영상 — 받은 GIF 를 소리 없는 MP4 로 바꿨다. 화면에 들어올 때만 재생한다 (Clip.tsx).
export type ClipInfo = { src: string; poster: string; alt: string };
const clip = (name: string, alt: string): ClipInfo => ({ src: `${VIEUM.path}/${name}.mp4`, poster: `${VIEUM.path}/${name}.webp`, alt });

export const BRAND = { name: VIEUM.name, nameEn: VIEUM.nameEn, place: "[지역]", summary: "수영장과 노천탕, 소나무가 있는 붉은 벽돌집" };

// 첫 장면 — 같은 자리의 낮과 밤. 스크롤하는 동안 해가 넘어가며 밤 사진으로 바뀐다
export const DAY_TO_NIGHT = {
  day: { ...shot("pool-day-tall", "낮의 야외 수영장과 붉은 벽돌집, 라탄 의자 두 개"), label: "낮", line: ["낮에는", "물빛 곁에"] },
  night: { ...shot("pool-night", "조명이 켜진 밤의 수영장과 벽돌집"), label: "밤", line: ["밤에는", "불빛 곁에"] },
};

// 실내 정원 벽에 적힌 문장에서 가져왔다
export const OPENING = {
  lines: ["비워 두었습니다.", "좋아하는 사람들과", "가장 좋은 시간을 채우시라고."],
  body: "마당에는 수영장과 노천탕, 둘러앉아 불을 피우는 자리가 있습니다. 집 안에는 천창 아래 올리브나무가 서 있습니다.",
};

// 집 — 옆으로 이어지는 한 줄. size: 그림의 높이 (tall 가장 높게 · mid · low)
export type StripItem = { title: string; body: string; size: "tall" | "mid" | "low"; shot?: Shot; clip?: ClipInfo };
export const HOUSE: { title: string; items: StripItem[] } = {
  title: "집",
  items: [
    { title: "현관", body: "헤링본 바닥과 나무 벤치, 부드럽게 굽은 벽", size: "mid", shot: shot("entrance", "헤링본 타일 바닥과 나무 벤치 너머로 주방이 보이는 현관") },
    { title: "실내 정원", body: "천창 아래 올리브나무", size: "tall", shot: shot("indoor-garden", "둥근 기둥 옆으로 올리브나무가 선 실내 정원과 거실") },
    { title: "거실", body: "창을 열면 바로 데크와 수영장", size: "tall", shot: shot("living", "수영장이 보이는 창가에 베이지색 소파와 주황색 암체어가 놓인 거실") },
    { title: "거실 안쪽", body: "둥근 기둥을 돌면 정원", size: "low", shot: shot("living-hall", "둥근 기둥과 곡선 화단, 주황색 암체어가 보이는 거실 안쪽") },
    { title: "거실 창가", body: "실링팬 아래 둘러앉는 낮은 소파", size: "mid", clip: clip("clip-living", "수영장이 보이는 창과 소파가 있는 거실을 비추는 영상") },
    { title: "주방", body: "여럿이 함께 차리기 좋은 자리", size: "mid", shot: shot("kitchen", "아일랜드 조리대와 벽면 수납장, 식탁이 보이는 주방") },
    { title: "조리대", body: "아일랜드와 긴 조리대", size: "tall", clip: clip("clip-kitchen", "조리대와 식탁을 천천히 비추는 영상") },
    { title: "식탁", body: "차리고 먹고 이야기하는 긴 식탁 하나", size: "mid", shot: shot("dining", "크림색과 주황색 의자가 놓인 긴 식탁과 조리대") },
    { title: "침실", body: "낮은 단 위에 나란한 침대 둘", size: "mid", shot: shot("bedroom", "커튼을 단 창 아래 침대 두 개가 나란히 놓인 침실") },
    { title: "욕실", body: "챙겨 둔 수건", size: "low", shot: shot("washbasin", "세면대 아래 선반에 수건이 놓인 욕실") },
  ],
};

// 마당 — 낮
export const YARD = {
  title: "마당",
  wide: { ...shot("bath-pavilion", "지붕을 얹은 노천탕과 뒤로 보이는 벽돌집, 소나무"), caption: "소나무 옆, 지붕 하나를 얹은 노천탕" },
  bath: { ...shot("outdoor-bath", "검은 돌로 마감한 노천탕과 노랗게 물든 나무"), title: "노천탕", body: "검은 돌로 마감한 탕에 몸을 담그면 눈앞이 바로 나무입니다." },
  clip: clip("clip-yard-day", "마당의 디딤돌과 벽돌집을 천천히 비추는 영상"),
  fire: { ...shot("fire-pit", "둥근 담 안에 화로와 라탄 의자가 놓인 자리"), title: "불 피우는 자리", body: "둥글게 두른 낮은 담 안에 화로와 의자를 두었습니다." },
  pines: { ...shot("pines", "돌담을 따라 소나무가 늘어선 집 옆 언덕"), title: "소나무 언덕", body: "집 옆 돌담을 따라 걷습니다." },
};

// 밤
export const NIGHT = {
  title: ["김이 오르고,", "불이 켜지고."],
  bath: shot("outdoor-bath-night", "불 켜진 집을 배경으로 김이 오르는 밤의 노천탕"),
  path: { ...shot("garden-path", "아래에서 불빛이 새어 나오는 디딤돌이 이어진 밤의 마당"), title: "디딤돌", body: "발밑에 불이 켜집니다." },
  shower: { ...shot("outdoor-shower", "나무 담장 사이 흰 벽에 달린 야외 샤워기"), title: "야외 샤워", body: "나무 담장 안쪽에 있습니다." },
  clip: { ...clip("clip-yard-night", "조명이 켜진 밤의 마당과 수영장을 비추는 영상"), title: "수영장", body: "물속에도 불이 들어옵니다." },
};

// 비치된 편의물품 — 작은 사진과 이름만. 사진은 정사각형(item-이름.webp).
const item = (name: string, label: string) => ({ src: `${VIEUM.path}/item-${name}.webp`, label });
export const ITEMS = [
  { group: "주방", items: [item("coffee", "캡슐 커피 머신"), item("rice-cooker", "전기밥솥"), item("pots", "냄비 · 프라이팬"), item("utensils", "조리도구"), item("dishes", "그릇"), item("wine-glasses", "와인잔"), item("dispensers", "핸드워시 · 주방세제")] },
  { group: "생활 · 욕실", items: [item("laundry", "세탁기 · 건조기"), item("vacuum", "무선 청소기"), item("speaker", "스피커"), item("hair-dryer", "헤어드라이어"), item("towels", "수건")] },
];

export const LOCATION = { title: "오시는 길", body: "[동네 소개 한두 문장]", area: "[시·군·구·동]" };
export const HOUSE_RULES = ["[이용 규칙 — 흡연·반려동물·방문객]", "[수영장·노천탕·화로 이용 시간과 안전 안내]"]; // 관리자 화면에 넣은 이용 안내가 먼저다
export const ENDING = { ...shot("sign", "콘크리트 벽에 븨움, VIEUM 이라고 적힌 간판"), lines: ["나머지는", "비워 두고 오세요."] };
export const CHECKOUT_PHOTO = shot("pool-day", "나무 데크와 이어진 낮의 야외 수영장과 벽돌집");

// 명조 글꼴로 그리는 글 (글꼴에 이 글자들이 모두 들어 있어야 한다)
export const SERIF_TEXT = [
  BRAND.name, ...DAY_TO_NIGHT.day.line, ...DAY_TO_NIGHT.night.line, ...OPENING.lines, HOUSE.title, YARD.title, ...NIGHT.title, ...ENDING.lines, LOCATION.title,
  ...[YARD.bath, YARD.fire, YARD.pines, NIGHT.path, NIGHT.shower, NIGHT.clip].map(place => place.title),
  "비치된 편의물품", "비어 있는 날", "머물기 전에", "내 예약 확인", "예약 확인과 결제", "예약 신청", "0123456789.→년월일박원,",
].join("");

const roomNames: Record<string, string> = VIEUM.roomNames;
export const ROOM_KEYS = Object.keys(roomNames);
export const VIEUM_SITE: StaySite = {
  key: VIEUM.key, name: VIEUM.name, label: `${VIEUM.name} ${VIEUM.nameEn}`, path: VIEUM.path, api: "/api/vieum",
  codePrefix: VIEUM.codePrefixes[0], backLabel: "븨움 페이지로 돌아가기",
  roomKeys: ROOM_KEYS, defaultRoom: ROOM_KEYS[0],
  rooms: Object.fromEntries(ROOM_KEYS.map(key => [key, { name: roomNames[key], en: VIEUM.nameEn }])),
};
