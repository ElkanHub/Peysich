"use client";
import { useState } from "react";

/** One line for this term and, dashed, the last one: is it going up or down, and
 *  is that usual for this time of term? Touch or point at a week to read it. */
export function Trend({ now, before, lo = 0, hi = 100, nowLabel = "This term", beforeLabel = "Last term", what }: {
  now: (number | null)[]; before?: (number | null)[] | null; lo?: number; hi?: number; nowLabel?: string; beforeLabel?: string;
  /** what the percent is of, for the line under the finger and for a screen reader */ what: string;
}) {
  const [at, setAt] = useState<number | null>(null);
  const n = Math.max(now.length, before?.length ?? 0), last = now.reduce<number>((a, v, i) => (v !== null ? i : a), -1);
  if (last < 0) return <p className="text-[15px] text-muted-foreground">The line starts with the first week that has records.</p>;
  const x = (i: number) => (n === 1 ? 50 : (i / (n - 1)) * 100), y = (v: number) => (1 - (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * 100;
  // a week with nothing recorded breaks the line instead of drawing through it
  const path = (v: (number | null)[]) => v.map((p, i) => (p === null ? "" : `${i === 0 || v[i - 1] === null ? "M" : "L"}${x(i)} ${y(p)}`)).join(" ");
  const i = at ?? last, val = now[i] ?? null, old = before?.[i] ?? null;
  const point = (e: React.PointerEvent<HTMLDivElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    setAt(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - b.left) / b.width) * (n - 1)))));
  };
  return (
    <figure>
      <p className="mb-2 flex min-h-6 flex-wrap items-center gap-x-4 text-[14px]" data-nums="" aria-live="polite">
        <b className="font-semibold">Week {i + 1}</b>
        <span className="flex items-center gap-1.5"><i className="h-0.5 w-4 rounded bg-data" />{nowLabel} <b>{val === null ? "none" : `${Math.round(val)}%`}</b></span>
        {before && <span className="flex items-center gap-1.5 text-muted-foreground"><i className="w-4 border-t-2 border-dashed border-faint" />{beforeLabel} {old === null ? "none" : `${Math.round(old)}%`}</span>}
      </p>
      <div className="flex gap-2">
        <div aria-hidden className="flex h-40 w-9 shrink-0 flex-col justify-between text-right text-[12px] leading-none text-muted-foreground" data-nums=""><span>{hi}%</span><span>{(hi + lo) / 2}%</span><span>{lo}%</span></div>
        <div className="relative h-40 flex-1 cursor-crosshair touch-pan-y" onPointerMove={point} onPointerDown={point} onPointerLeave={() => setAt(null)}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" role="img" aria-label={`${what}, week by week: ${now.map((v, k) => `week ${k + 1} ${v === null ? "none" : `${Math.round(v)}%`}`).join(", ")}`}>
            {[0, 50, 100].map((g) => <line key={g} x1="0" x2="100" y1={g} y2={g} stroke="var(--border)" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
            {before && <path d={path(before)} fill="none" stroke="var(--faint)" strokeWidth="2" strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />}
            <path d={path(now)} fill="none" stroke="var(--data)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            {at !== null && <line x1={x(i)} x2={x(i)} y1="0" y2="100" stroke="var(--border-strong)" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
          </svg>
          {val !== null && <i aria-hidden className="absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-data" style={{ left: `${x(i)}%`, top: `${y(val)}%` }} />}
        </div>
      </div>
      <figcaption className="ml-11 mt-1.5 flex justify-between text-[12px] text-muted-foreground" data-nums=""><span>Week 1</span><span>Week {n}</span></figcaption>
    </figure>
  );
}
