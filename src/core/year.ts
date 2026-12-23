/* The year end, pure half: tested by `pnpm run check:year`, no database. */

export type YearTerm = { id: string; name: string; yearId: string; startsAt: string; endsAt: string; state: "upcoming" | "open" | "ended" | "closed" };
export type Year = { id: string; name: string; startsAt: string };

/** May the year be closed now? `year` is the one being closed; `next` a later
 *  year whose dates already exist (made by hand), to move the children into. */
export function yearEnd(terms: YearTerm[], years: Year[], movedInto: Set<string>):
  { ok: true; year: Year; next: Year | null } | { ok: false; why: string; go?: "home" | "settings" } {
  if (!terms.length) return { ok: false, why: "Set up the academic year and term dates first.", go: "settings" };
  const running = terms.find((t) => t.state === "open" || t.state === "ended");
  if (running) return { ok: false, why: `Close ${running.name} first. The year closes only when every term has.`, go: "home" };
  const lastClosed = terms.filter((t) => t.state === "closed").sort((a, b) => b.startsAt.localeCompare(a.startsAt))[0];
  if (!lastClosed) return { ok: false, why: "No term has run yet, so there is no year to close.", go: "settings" };
  const year = years.find((y) => y.id === lastClosed.yearId)!;
  const left = terms.filter((t) => t.yearId === year.id && t.state !== "closed").sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  if (left.length) return { ok: false, why: `${left.map((t) => t.name).join(" and ")} of ${year.name} ${left.length === 1 ? "is" : "are"} still to come. The year closes after the last one.`, go: "home" };
  const next = years.filter((y) => y.startsAt > year.startsAt).sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0] ?? null;
  if (next && movedInto.has(next.id)) return { ok: false, why: `${year.name} is already closed and the children have moved up for ${next.name}.`, go: "home" };
  return { ok: true, year, next };
}

type Span = { name: string; startsAt: string; endsAt: string };
/** Why a set of term dates cannot stand; "" when it can. */
export function datesProblem(fresh: Span[], existing: Span[] = []): string {
  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  for (const t of fresh) {
    if (!ISO.test(t.startsAt) || !ISO.test(t.endsAt)) return `${t.name} needs a first and a last day.`;
    if (t.endsAt <= t.startsAt) return `${t.name} ends before it starts.`;
  }
  for (let i = 0; i < fresh.length; i++) for (const o of [...fresh.slice(i + 1), ...existing])
    if (fresh[i].startsAt <= o.endsAt && fresh[i].endsAt >= o.startsAt) return `${fresh[i].name} and ${o.name} overlap.`;
  for (let i = 1; i < fresh.length; i++) if (fresh[i].startsAt < fresh[i - 1].startsAt) return `${fresh[i].name} is before ${fresh[i - 1].name}.`;
  return "";
}

/** Next year's dates, suggested from this year's: the same days, 364 days on,
 *  so every term starts on the same weekday. */
export function nextYearDates(terms: Span[]): Span[] {
  const on = (d: string) => new Date(Date.parse(d) + 364 * 86_400_000).toISOString().slice(0, 10);
  return [...terms].sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map((t) => ({ name: t.name, startsAt: on(t.startsAt), endsAt: on(t.endsAt) }));
}
export const nextYearName = (name: string, startsAt: string) => {
  const m = /^(\d{4})\D+(\d{4})$/.exec(name.trim());
  const y = m ? Number(m[1]) + 1 : Number(startsAt.slice(0, 4)) + 1;
  return `${y}/${y + 1}`;
};
