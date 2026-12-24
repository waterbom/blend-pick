// 븨움(VIEUM) 페이지 콘텐츠 — 문구·사진은 여기만 고치면 화면에 반영된다. 이름·객실·요금·인원의 기본값은 lib/vieum.cjs 에 있다.
//
// ★ 설명은 받은 사진(2026-12)에 보이는 것만 적었다. 치수·거리·인원·운영 시간처럼 사진으로 알 수 없는 것은 적지 않는다.
// ★ [대괄호]는 아직 받지 못한 정보다. 모두 바꾼 뒤에 공개한다 — tests/vieum.cjs 가 공개 상태(published)에서 하나라도 남아 있으면 실패한다.
// ★ 이 파일은 서버에서만 읽는다 (예약 정의가 node 모듈을 쓴다). "use client" 화면에는 필요한 값만 넘긴다.
// ★ LIMEN 의 문구·사진·위치 정보를 옮겨 오지 않는다. 같은 것은 디자인 언어와 움직임, 예약 과정이다.
import type { Photo, Space, StaySite } from "@/components/limen/content";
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
export type SizedPhoto = Photo & { width: number; height: number };
export const photo = (name: PhotoName): SizedPhoto => {
  const [width, height, smallWidth] = PHOTO_SIZES[name];
  return { src: `${VIEUM.path}/${name}.webp`, small: `${VIEUM.path}/${name}-sm.webp`, width, height, smallWidth };
};
export type Shot = { photo: SizedPhoto; alt: string };
const shot = (name: PhotoName, alt: string): Shot => ({ photo: photo(name), alt });

export const BRAND = {
  name: VIEUM.name,
  nameEn: VIEUM.nameEn,
  place: "[지역]",
  kind: "PRIVATE STAY",
  title: ["좋아하는 사람들과,", "가장 좋은 시간에"], // 실내 정원 벽에 적힌 문장
  subtitle: "수영장과 노천탕, 소나무가 있는 붉은 벽돌집",
  hero: shot("pool-day-tall", "붉은 벽돌집 앞 데크와 야외 수영장, 라탄 의자 두 개"),
};

export const INTRO = {
  title: ["문을 닫으면", "우리뿐인 하루"],
  body: "마당에는 수영장과 노천탕, 둘러앉아 불을 피우는 자리가 있습니다. 집 안으로 들어오면 천창 아래 올리브나무가 선 작은 정원이 먼저 보입니다.",
  photos: [{ ...shot("sign", "콘크리트 벽에 븨움, VIEUM 이라고 적힌 간판"), label: "븨움 VIEUM" }, { ...shot("indoor-garden", "둥근 기둥 옆으로 올리브나무가 선 실내 정원과 거실"), label: "실내 정원" }],
};

// 바깥 공간 — 앞의 두 장을 크게 보여 준다
export const OUTDOOR = {
  title: ["집 밖에서", "더 오래 머무는 곳"],
  items: [
    { ...shot("pool-day", "나무 데크와 이어진 낮의 야외 수영장과 벽돌집"), en: "POOL", title: "야외 수영장", body: "거실 창을 열면 바로 데크와 수영장입니다. 해가 지면 물속에 불이 켜집니다." },
    { ...shot("bath-pavilion", "지붕을 얹은 노천탕과 뒤로 보이는 벽돌집, 소나무"), en: "OUTDOOR BATH", title: "노천탕", body: "소나무 옆 지붕 아래, 검은 돌로 마감한 탕입니다. 옆에 나무 벤치가 있습니다." },
    { ...shot("outdoor-bath-night", "불 켜진 집을 배경으로 김이 오르는 밤의 노천탕"), en: "AT NIGHT", title: "김이 오르는 밤", body: "어두워지면 집의 불빛이 물 위에 비칩니다." },
    { ...shot("fire-pit", "둥근 담 안에 화로와 라탄 의자가 놓인 자리"), en: "FIRE PIT", title: "불을 피우는 자리", body: "낮은 담이 바람을 막아 주는 둥근 자리에 화로와 의자를 두었습니다." },
    { ...shot("outdoor-shower", "나무 담장 사이 흰 벽에 달린 야외 샤워기"), en: "SHOWER", title: "야외 샤워", body: "수영장 옆에서 바로 씻을 수 있습니다." },
    { ...shot("pines", "돌담을 따라 소나무가 늘어선 집 옆 언덕"), en: "PINES", title: "소나무 언덕", body: "집 옆 돌담을 따라 소나무가 늘어서 있습니다." },
  ],
};

// 문을 지나는 장면에 차례로 떠오르는 짧은 문장
export const PASSAGE = { lines: ["디딤돌을 따라", "불빛을 밟고 걸으면", "오늘 머물 집입니다."], ...shot("garden-path", "아래에서 불빛이 새어 나오는 디딤돌이 이어진 밤의 마당") };

// 실내 공간 둘러보기 — 객실마다 한 장 이상
const space = (name: PhotoName, label: string, title: string, body: string, points: string[], alt: string): Space => ({ key: name, label, title, body, points, photo: photo(name), alt });
const HOUSE: Space[] = [
  space("entrance", "ENTRANCE", "불빛이 먼저 맞는 현관", "헤링본 타일 바닥과 나무 벤치를 지나면 부드럽게 굽은 벽 너머로 집 안이 보입니다.", ["나무 벤치", "실내화"], "헤링본 타일 바닥과 나무 벤치 너머로 주방이 보이는 현관"),
  space("living", "LIVING", "수영장을 마주 보는 거실", "큰 창 너머가 바로 데크와 수영장입니다. 낮은 소파와 주황색 암체어에 둘러앉기 좋습니다.", ["넓은 소파", "실링팬", "수영장 쪽 큰 창"], "수영장이 보이는 창가에 베이지색 소파와 주황색 암체어가 놓인 거실"),
  space("living-hall", "INDOOR GARDEN", "천창 아래 작은 정원", "둥근 기둥을 돌면 올리브나무와 풀을 심은 화단이 나옵니다. 낮에는 천창으로 빛이 듭니다.", ["올리브나무", "천창"], "둥근 기둥과 곡선 화단, 주황색 암체어가 보이는 거실 안쪽"),
  space("kitchen", "KITCHEN", "여럿이 함께 차리는 주방", "아일랜드와 긴 조리대가 나란히 있어 여럿이 움직여도 넉넉합니다.", ["아일랜드", "인덕션", "벽면 수납장"], "아일랜드 조리대와 벽면 수납장, 식탁이 보이는 주방"),
  space("dining", "DINING", "긴 식탁 하나", "주방 바로 앞에 긴 식탁을 두었습니다. 차리고 먹고 이야기하는 자리가 한곳에 있습니다.", ["긴 식탁", "창가 와인잔"], "크림색과 주황색 의자가 놓인 긴 식탁과 조리대"),
  space("bedroom", "BEDROOM", "낮은 단 위의 침실", "은은한 조명을 두른 낮은 단 위에 침대를 나란히 놓았습니다. 옆문을 열면 바로 바깥입니다.", ["나란한 침대 2", "바깥으로 난 문"], "커튼을 단 창 아래 침대 두 개가 나란히 놓인 침실"),
  space("washbasin", "BATHROOM", "밝고 단정한 욕실", "돌 질감의 세면대 아래에 수건을 챙겨 두었습니다.", ["수건", "헤어드라이어"], "세면대 아래 선반에 수건이 놓인 욕실"),
];

// 짧은 영상 — 받은 GIF(개당 8–12MB)를 소리 없는 MP4(0.2–0.5MB)로 바꿨다. 화면에 들어올 때만 재생한다.
const clip = (name: string, label: string, alt: string) => ({ src: `${VIEUM.path}/${name}.mp4`, poster: `${VIEUM.path}/${name}.webp`, label, alt });
export const CLIPS = [
  clip("clip-yard-day", "낮의 마당", "마당의 디딤돌과 벽돌집을 천천히 비추는 영상"),
  clip("clip-living", "거실", "수영장이 보이는 창과 소파가 있는 거실을 비추는 영상"),
  clip("clip-kitchen", "주방", "조리대와 식탁을 천천히 비추는 영상"),
  clip("clip-yard-night", "밤의 마당", "조명이 켜진 밤의 마당과 수영장을 비추는 영상"),
];

// 비치된 편의물품 — 작은 사진과 이름만. 사진은 360×360 정사각형(item-이름.webp).
const item = (name: string, label: string) => ({ src: `${VIEUM.path}/item-${name}.webp`, label });
export const ITEMS = [
  { group: "주방", items: [item("coffee", "캡슐 커피 머신"), item("rice-cooker", "전기밥솥"), item("pots", "냄비 · 프라이팬"), item("utensils", "조리도구"), item("dishes", "그릇"), item("wine-glasses", "와인잔"), item("dispensers", "핸드워시 · 주방세제")] },
  { group: "생활 · 욕실", items: [item("laundry", "세탁기 · 건조기"), item("vacuum", "무선 청소기"), item("speaker", "스피커"), item("hair-dryer", "헤어드라이어"), item("towels", "수건")] },
];

type RoomIntro = { name: string; en: string; summary: string; photo: SizedPhoto; alt: string };
export const ROOM_KEYS = Object.keys(VIEUM.roomNames);
const roomNames: Record<string, string> = VIEUM.roomNames;
export const ROOMS: Record<string, RoomIntro> = Object.fromEntries(ROOM_KEYS.map(key => [key, {
  name: roomNames[key], en: "THE HOUSE", summary: "거실과 주방, 침실, 수영장과 노천탕이 있는 마당까지.", ...shot("pool-night", "조명이 켜진 밤의 수영장과 벽돌집"),
}]));
export const SPACES_BY_ROOM: Record<string, Space[]> = Object.fromEntries(ROOM_KEYS.map(key => [key, HOUSE]));

// 위치를 받기 전에는 nearby 를 비워 둔다 — 비어 있으면 그 자리를 그리지 않는다
export const LOCATION: { title: string; body: string; area: string; nearby: { title: string; body: string }[] } = {
  title: "[위치 소개 제목]", body: "[동네 소개 한두 문장]", area: "[시·군·구·동]", nearby: [],
};
export const CLOSING = { lines: ["하루를 비워 두고,", "함께 머물러 보세요."], ...shot("outdoor-bath", "검은 돌로 마감한 노천탕과 노랗게 물든 나무") };

export const GUIDE = {
  hosting: "머무는 동안 궁금한 것이 있으면 편하게 물어봐 주세요.",
  hours: null, // 기본 체크인·체크아웃 시간: { checkIn: "15:00", checkOut: "11:00" } 형식. 관리자 화면에 넣은 값이 먼저다
  houseRules: ["[이용 규칙 — 흡연·반려동물·방문객]", "[수영장·노천탕·화로 이용 시간과 안전 안내]"],
};

export const VIEUM_SITE: StaySite = {
  key: VIEUM.key, name: VIEUM.name, label: `${VIEUM.name} ${VIEUM.nameEn}`, path: VIEUM.path, api: "/api/vieum", checkoutPath: `${VIEUM.path}/checkout`,
  codePrefix: VIEUM.codePrefixes[0], backLabel: "븨움 페이지로 돌아가기",
  roomKeys: ROOM_KEYS, defaultRoom: ROOM_KEYS[0],
  rooms: Object.fromEntries(ROOM_KEYS.map(key => [key, { name: ROOMS[key].name, en: ROOMS[key].en }])),
};
