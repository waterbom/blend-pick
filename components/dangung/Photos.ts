// 원본 사진(jpg)은 받은 그대로 둔다 — 크게 보기와 img 의 src 는 항상 원본이다.
export const photoPath = (id: number) => `/hotel/dangung/photo-${String(id).padStart(2, '0')}.jpg`;
// 화면 크기에 맞춰 내려받는 경량본 (webp 240w · 720w · 1200w). 원본에서 크기만 줄인 것이고 보정하지 않았다.
// 사진을 추가하면 같은 이름 규칙으로 경량본도 함께 넣는다 (docs/dangung-booking.md).
const variant = (id: number, width: 240 | 720 | 1200) => photoPath(id).replace('.jpg', `-${width}.webp`);
export const photoThumb = (id: number) => variant(id, 240);
export const photoSrcSet = (id: number) => `${variant(id, 720)} 720w, ${variant(id, 1200)} 1200w, ${photoPath(id)} ${getPhoto(id).width}w`;
// Keep the actual photo in the lightbox and supply efficient, non-generative display sizes in the hero.
export const heroPhotoSrcSet = (id: number) => id === 18
  ? `${variant(id, 720)} 720w, ${variant(id, 1200)} 1200w, /hotel/dangung/photo-18-hero-1536.webp 1536w, /hotel/dangung/photo-18-hero-2304.webp 2304w`
  : photoSrcSet(id);

// Supplied photographs only: these are the actual Dangung spaces, not stock imagery.
export const dangungPhotos = [
  { id: 1, label: '한옥과 정원', alt: '잔디 정원에서 바라본 단궁 한옥 전경', width: 1536, height: 1024 },
  { id: 2, label: '봄', alt: '봄날의 단궁 한옥과 정원', width: 1224, height: 1240 },
  { id: 3, label: '여름', alt: '장미가 핀 여름날의 단궁 처마', width: 1224, height: 1278 },
  { id: 4, label: '가을', alt: '붉게 물든 가을 단풍과 단궁 정원', width: 1224, height: 1218 },
  { id: 5, label: '겨울', alt: '눈이 쌓인 단궁 한옥의 겨울 풍경', width: 1224, height: 1292 },
  { id: 6, label: '잔디 정원', alt: '한옥으로 둘러싸인 단궁의 넓은 잔디 정원', width: 1224, height: 914 },
  { id: 7, label: '침실', alt: '침대와 화장대가 놓인 단궁 침실', width: 1536, height: 1024 },
  { id: 8, label: '거실', alt: '소파와 테이블이 놓인 단궁 거실', width: 1536, height: 1024 },
  { id: 9, label: '주방', alt: '싱크대와 조리 공간이 있는 단궁 주방', width: 1536, height: 1024 },
  { id: 10, label: '실내 공간', alt: '넓은 바닥이 보이는 단궁 실내 공간', width: 1536, height: 1024 },
  { id: 11, label: '욕실', alt: '세면대와 거울이 있는 단궁 욕실', width: 1536, height: 1024 },
  { id: 12, label: '다이닝', alt: '단궁 식사 공간과 테이블', width: 1536, height: 1024 },
  { id: 13, label: '복도', alt: '객실을 이어주는 단궁 실내 복도', width: 1536, height: 1024 },
  { id: 14, label: '실내 분위기', alt: '조명이 켜진 단궁 식사 공간', width: 1536, height: 1024 },
  { id: 15, label: '단궁곰탕', alt: '단궁곰탕 간판이 보이는 한옥 외관', width: 1536, height: 1024 },
  { id: 16, label: '바비큐', alt: '정원 옆 나무 테이블과 그릴이 있는 바비큐장', width: 1536, height: 1024 },
  { id: 17, label: '처마 아래', alt: '한옥 처마 아래 의자가 놓인 데크', width: 1536, height: 1024 },
  { id: 18, label: '한옥 전경', alt: '정원에서 바라본 단궁 한옥 외관', width: 1536, height: 1024 },
  { id: 19, label: '정원의 길', alt: '초록 식재와 계단이 있는 단궁 정원', width: 1536, height: 1024 },
  { id: 20, label: '함께한 순간', alt: '단궁 잔디 정원에서 보내는 시간', width: 1224, height: 1474 },
  { id: 21, label: '추억을 남기는 길', alt: '한옥을 향해 이어지는 단궁 계단', width: 1224, height: 1486 },
  { id: 22, label: '우리의 하루', alt: '푸른 하늘 아래 단궁 한옥과 잔디 정원', width: 2048, height: 1595 },
] as const;

// Begin the main gallery with an architectural view rather than a lawn-dominant crop.
export const dangungGalleryPhotos = [getPhoto(18), ...dangungPhotos.filter(photo => photo.id !== 18)];

export function getPhoto(id: number) {
  return dangungPhotos.find(photo => photo.id === id) ?? dangungPhotos[0];
}
