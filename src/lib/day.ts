/** One way to write a date, everywhere a person reads it: "Tue 8 Dec", with the
 *  year only when it is not this one ("8 Dec 2025"). Never 2026-12-08. */
export function fmtDate(d: string | Date | null | undefined, opts: { weekday?: boolean; year?: boolean } = {}): string {
  if (!d) return "";
  const date = typeof d === "string" ? new Date(d.length === 10 ? `${d}T12:00:00Z` : d) : d;
  if (Number.isNaN(+date)) return "";
  const year = opts.year ?? date.getUTCFullYear() !== new Date().getUTCFullYear();
  return date.toLocaleDateString("en-GB", {
    timeZone: "UTC", day: "numeric", month: "short",
    ...(opts.weekday ? { weekday: "short" as const } : {}), ...(year ? { year: "numeric" as const } : {}),
  }).replace(",", "").replace("Sept", "Sep");
}
/** "14:05" on the school's clock (Ghana is UTC). */
export const fmtTime = (d: Date) => d.toISOString().slice(11, 16);
