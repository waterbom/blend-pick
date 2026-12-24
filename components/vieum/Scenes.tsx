"use client";

import { useEffect } from "react";

// 븨움 페이지의 움직임 — 빛이 옮겨 가는 것처럼 천천히, 스크롤한 만큼만.
//  · data-p="pin"   화면에 붙어 있는 동안 지나간 정도를 --p(0→1)로 넘긴다 (낮 → 밤)
//  · data-p="pass"  화면 아래에서 들어와 위로 나갈 때까지를 --p 로 넘긴다 (곡선 그리기, 사진이 화면 끝까지 넓어지기)
//  · data-in        처음 보일 때 한 번 is-in 을 붙인다
// 성능: 한 프레임에 한 번, 화면 근처의 것만, 위치를 모두 읽은 뒤에 쓴다. 값은 그 요소에만 쓴다.
// '동작 줄이기' 설정이면 아무것도 붙이지 않는다 — 처음부터 모두 보이는 정지 화면이다.
export default function Scenes() {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>(".vu");
    if (!root || !("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    root.dataset.motion = "on";
    const appear = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) { entry.target.classList.add("is-in"); appear.unobserve(entry.target); }
    }, { rootMargin: "0px 0px -12% 0px" });
    root.querySelectorAll("[data-in]").forEach(el => appear.observe(el));

    const live = new Set<HTMLElement>(), last = new Map<HTMLElement, string>();
    let frame = 0;
    const update = () => {
      frame = 0;
      const vh = window.innerHeight, read = Array.from(live, el => [el, el.getBoundingClientRect()] as const);
      for (const [el, rect] of read) {
        const p = el.dataset.p === "pin" ? -rect.top / Math.max(1, rect.height - vh) : (vh - rect.top) / (vh + rect.height);
        const value = Math.max(0, Math.min(1, p)).toFixed(3);
        if (last.get(el) !== value) { last.set(el, value); el.style.setProperty("--p", value); }
      }
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    const near = new IntersectionObserver(entries => {
      for (const entry of entries) { if (entry.isIntersecting) live.add(entry.target as HTMLElement); else live.delete(entry.target as HTMLElement); }
      schedule();
    }, { rootMargin: "20% 0px" });
    root.querySelectorAll<HTMLElement>("[data-p]").forEach(el => near.observe(el));
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      appear.disconnect(); near.disconnect(); cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule); window.removeEventListener("resize", schedule);
      delete root.dataset.motion;
    };
  }, []);
  return null;
}
