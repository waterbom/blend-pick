"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

// 집 안을 옆으로 이어 보여 주는 한 줄 — 브라우저의 가로 스크롤을 그대로 쓴다. 아래 선 위의 동그라미가 지금 위치를 알려 준다.
export default function Strip({ label, count, children }: { label: string; count: number; children: ReactNode }) {
  const list = useRef<HTMLUListElement>(null), dot = useRef<HTMLElement>(null);
  const [ends, setEnds] = useState({ start: true, end: false });
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const max = el.scrollWidth - el.clientWidth, at = max > 0 ? el.scrollLeft / max : 0;
      dot.current?.style.setProperty("--at", at.toFixed(3));
      setEnds(prev => { const start = at < 0.01, end = at > 0.99; return prev.start === start && prev.end === end ? prev : { start, end }; });
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    schedule();
    el.addEventListener("scroll", schedule, { passive: true });
    return () => { el.removeEventListener("scroll", schedule); cancelAnimationFrame(frame); };
  }, []);
  const move = (direction: number) => {
    const el = list.current;
    if (el) el.scrollBy({ left: direction * el.clientWidth * 0.7, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  return <>
    <ul className="vu-strip" ref={list} tabIndex={0} aria-label={`${label} ${count}장, 옆으로 넘겨 보기`}>{children}</ul>
    <div className="vu-strip-nav">
      <span aria-hidden="true"><i ref={dot} /></span>
      <button type="button" aria-label="이전 사진" disabled={ends.start} onClick={() => move(-1)}>←</button>
      <button type="button" aria-label="다음 사진" disabled={ends.end} onClick={() => move(1)}>→</button>
    </div>
  </>;
}
