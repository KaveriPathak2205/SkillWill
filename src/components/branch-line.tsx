"use client";

import { useEffect, useState } from "react";

export function BranchLine({
  container,
  from,
  to,
  phase,
}: {
  container: HTMLElement | null;
  from: HTMLElement | null;
  to: HTMLElement | null;
  phase: "hidden" | "draw" | "pulse" | "done" | "error";
}) {
  const [path, setPath] = useState("");

  useEffect(() => {
    if (!container || !from || !to || phase === "hidden") {
      setPath("");
      return;
    }
    const measure = () => {
      const box = container.getBoundingClientRect();
      const start = from.getBoundingClientRect();
      const end = to.getBoundingClientRect();
      const x1 = start.left + start.width / 2 - box.left;
      const y1 = start.bottom - box.top;
      const x2 = end.left + end.width / 2 - box.left;
      const y2 = end.top - box.top;
      const light = document.documentElement.dataset.theme === "light";
      setPath(light ? wiggly(x1, y1, x2, y2) : `M ${x1} ${y1} C ${x1} ${y1 + 42}, ${x2} ${y2 - 36}, ${x2} ${y2}`);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [container, from, to, phase]);

  if (!path || phase === "hidden") return null;
  const moving = phase === "draw" || phase === "pulse";
  return (
    <>
      <svg className={`branch-line phase-${phase}`} aria-hidden="true">
        <path d={path} pathLength={1} />
      </svg>
      {moving ? <span className="yarn-star" style={{ offsetPath: `path('${path}')` }} /> : null}
    </>
  );
}

function wiggly(x1: number, y1: number, x2: number, y2: number) {
  const steps = 28;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.hypot(dx, dy) || 1;
  let path = "";
  for (let index = 0; index <= steps; index += 1) {
    const t = index / steps;
    const x = x1 + dx * t;
    const y = y1 + dy * t;
    const wave = Math.sin(t * Math.PI * 5) * 7;
    path += `${index === 0 ? "M" : "L"} ${x + (-dy / length) * wave} ${y + (dx / length) * wave} `;
  }
  return path;
}
