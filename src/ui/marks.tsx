/** Attendance at a glance, drawn as one small picture per row instead of a
 *  cell per day: a class of 60 over a term is 60 drawings, not 4,500 boxes. */

/** One bar a week, height = share in school. Weeks not yet reached stay faint. */
export function WeekBars({ weeks, active, className }: { weeks: (number | null)[]; active?: number; className?: string }) {
  const w = weeks.length * 8 - 2;
  // 60% to 100% fills the height: school attendance lives up there, and a flat row of full bars says nothing
  const h = (v: number) => Math.max(3, ((Math.max(60, v) - 60) / 40) * 24);
  return (
    <svg viewBox={`0 0 ${w} 24`} preserveAspectRatio="none" aria-hidden className={className ?? "h-6 w-full"}>
      {weeks.map((v, i) => (
        <rect key={i} x={i * 8} width={6} rx={1} y={24 - (v === null ? 2 : h(v))} height={v === null ? 2 : h(v)}
          fill={v === null ? "var(--border-strong)" : v < 85 ? "var(--danger)" : v < 92 ? "var(--warning)" : "var(--success)"}
          opacity={active === undefined || active === i ? 1 : 0.45} />
      ))}
    </svg>
  );
}

export const rateTone = (p: number | null) => p === null ? "text-muted-foreground" : p < 85 ? "text-danger" : p < 92 ? "text-warning" : "text-success";
