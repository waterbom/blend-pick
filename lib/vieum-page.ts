import type { StayConfig } from "@/components/limen/content";
import type { StaySelection } from "@/components/limen/Booking";
import { VIEUM, vieumCore } from "@/lib/vieum.cjs";
import { vieumServer } from "@/lib/vieum-server";

// 븨움의 페이지들이 함께 쓰는 것 — 설정 읽기와 주소에 담긴 일정 해석

export async function loadVieum(): Promise<{ config: StayConfig; pay: boolean }> {
  try {
    const stored = await vieumServer.stayService.readConfig();
    return { config: vieumCore.publicConfig(stored) as StayConfig, pay: vieumServer.stayService.payMode(stored) };
  } catch {
    // 테이블을 만들기 전이거나 DB 를 읽지 못하면 기본값(예약 닫힘)으로 그린다
    return { config: vieumCore.publicConfig({ ...vieumCore.DEFAULT_CONFIG }) as StayConfig, pay: false };
  }
}

type Query = Record<string, string | string[] | undefined>;
const isDay = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

/** ?in=2027-05-01&out=2027-05-02&guests=2 → 고른 일정. 형식이 틀리면 없는 것으로 본다 (예약 가능 여부는 달력과 서버가 확인한다) */
export function staySelection(query: Query): StaySelection | undefined {
  const { in: checkIn, out: checkOut } = query, guests = Number(query.guests);
  if (!isDay(checkIn) || !isDay(checkOut) || checkIn >= checkOut || Date.parse(checkOut) - Date.parse(checkIn) > 60 * 86400000) return undefined;
  return { checkIn, checkOut, guests: Number.isInteger(guests) && guests > 0 && guests <= 50 ? guests : 2 };
}

export const vieumRobots = VIEUM.published ? {} : { robots: { index: false, follow: false } };
