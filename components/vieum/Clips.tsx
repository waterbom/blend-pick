"use client";

import { useEffect, useRef, useState } from "react";

export type ClipInfo = { src: string; poster: string; label: string; alt: string };

// 짧은 영상 — 화면에 들어온 것만 소리 없이 재생하고, 벗어나면 멈춘다. 누르면 멈추거나 다시 재생한다.
// 화면에 가까워지기 전에는 영상을 내려받지 않는다 (preload none + 정지 사진). '동작 줄이기' 설정이면 누를 때만 재생한다.
function Clip({ src, poster, label, alt }: ClipInfo) {
  const video = useRef<HTMLVideoElement>(null), paused = useRef(false);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const el = video.current;
    if (!el || !("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !paused.current) void el.play().catch(() => {});
      else if (!entry.isIntersecting) el.pause();
    }, { threshold: 0.35 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const toggle = () => {
    const el = video.current;
    if (!el) return;
    paused.current = !el.paused;
    if (el.paused) void el.play().catch(() => {}); else el.pause();
  };
  return <li>
    <button type="button" onClick={toggle} aria-label={`${label} 영상 ${playing ? "멈추기" : "재생"}`}>
      <video ref={video} src={src} poster={poster} muted loop playsInline preload="none" width={404} height={720} aria-label={alt} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
      <span aria-hidden="true">{label}<i>{playing ? "❚❚" : "▶"}</i></span>
    </button>
  </li>;
}

export default function Clips({ clips }: { clips: ClipInfo[] }) {
  return <section className="vm-clips" aria-label="짧은 영상으로 보기">
    <ul className="lm-wrap" tabIndex={0} aria-label="숙소 영상 목록">{clips.map(clip => <Clip key={clip.src} {...clip} />)}</ul>
  </section>;
}
