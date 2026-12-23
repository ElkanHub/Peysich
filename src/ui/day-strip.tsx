"use client";
/** One letter a day, Monday to Friday: P present, L late, A absent,
 *  - not marked, H no school, . outside the term or still to come. */
export type Marks = string;
const TONE: Record<string, string> = { P: "var(--success)", L: "var(--warning)", A: "var(--danger)", "-": "var(--border-strong)", H: "var(--muted)" };

/** Every day of the term as a tick: height and colour say what happened. */
export function DayStrip({ marks, label, className }: { marks: Marks; label: string; className?: string }) {
  const W = 3, G = 1, n = marks.length, w = n * (W + G) + Math.floor(n / 5) * 2;
  const paths: Record<string, string> = {};
  for (let i = 0; i < n; i++) {
    const m = marks[i]; if (m === ".") continue;
    const x = i * (W + G) + Math.floor(i / 5) * 2;
    const h = m === "P" ? 10 : m === "L" ? 14 : m === "A" ? 20 : 4;
    paths[m] = (paths[m] ?? "") + `M${x} ${20 - h}h${W}v${h}h-${W}z`;
  }
  return (
    <svg viewBox={`0 0 ${w} 20`} preserveAspectRatio="none" role="img" aria-label={label} className={className ?? "h-5 w-full"}>
      {Object.entries(paths).map(([m, d]) => <path key={m} d={d} fill={TONE[m]} opacity={m === "P" ? 0.45 : 1} />)}
    </svg>
  );
}

