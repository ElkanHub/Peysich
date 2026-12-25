/* Where every page sits. One table, so Back is never forgotten on a page, never
 * points at something that is not there, and is in the same place saying where
 * it goes. Pages the menu or a tab opens have nothing above them. */

export type Place = { href: string; label: string };
type Rule = [RegExp, (m: RegExpMatchArray, q: URLSearchParams) => Place | null];

const NAMES: Record<string, string> = {
  students: "Students", guardians: "Parents", staff: "Staff", settings: "School settings", billing: "Your plan", attendance: "Attendance",
  assessment: "Scores", homework: "Homework", comms: "Announcements", fees: "Fees", admissions: "Admissions", analytics: "Analytics",
  calendar: "Calendar", archives: "Archives", reports: "Report cards", timetable: "Timetable", hr: "Leave", results: "Results",
};
const CONSOLE: Record<string, string> = { schools: "Schools", financials: "Financials" };

const SCHOOL: Rule[] = [
  [/^\/children\/[^/]+$/, () => ({ href: "/", label: "Home" })],
  [/^\/students\/(?!new$|import$)([^/]+)\/.+/, (m) => ({ href: `/students/${m[1]}`, label: "The child" })],
  [/^\/admissions\/(?!new$|setup$)([^/]+)\/offer$/, (m) => ({ href: `/admissions/${m[1]}`, label: "The application" })],
  [/^\/attendance\/register$/, (_, q) => q.get("s") ? { href: `/attendance/register?c=${q.get("c") ?? ""}`, label: "The class" }
    : q.get("c") ? { href: "/attendance/register", label: "Record book" } : { href: "/attendance", label: "Attendance" }],
  [/^\/assessment\/(?!matrix$)[^/]+\/[^/]+$/, () => ({ href: "/assessment", label: "Scores" })],
  [/^\/assessment$/, (_, q) => (q.get("c") ? { href: "/assessment", label: "Scores" } : null)],
  [/^\/homework$/, (_, q) => (q.get("c") ? { href: "/homework", label: "Homework" } : null)],
  [/^\/settings$/, (_, q) => (q.get("s") ? { href: "/settings", label: "School settings" } : null)],
  [/^\/archives\/([^/]+)$/, (m, q) => (q.get("s") ? { href: `/archives/${q.get("t") || m[1]}`, label: "The term" } : { href: "/archives", label: "Archives" })],
  [/^\/analytics$/, (_, q) => (q.get("l") === "first" ? { href: "/analytics", label: "Analytics" } : null)],
];

/** The page above this one, or null when it stands on its own. `path` is as in
 *  the address; the /s/<school> form some addresses carry is kept. */
export function above(path: string, q: URLSearchParams): Place | null {
  const base = path.match(/^\/s\/[^/]+/)?.[0] ?? "", p = path.slice(base.length) || "/";
  const at = (x: Place | null) => x && { ...x, href: base + x.href };
  if (p.startsWith("/platform")) {
    const [, , a, ...rest] = p.split("/");
    if (!rest.length) return null;
    return { href: rest.length > 1 && a === "financials" ? "/platform/financials/schools" : `/platform/${a}`, label: rest.length > 1 && a === "financials" ? "Schools" : CONSOLE[a] ?? "Back" };
  }
  for (const [re, f] of SCHOOL) { const m = p.match(re); if (m) return at(f(m, q)); }
  const parts = p.split("/").filter(Boolean);
  return parts.length > 1 ? at({ href: `/${parts[0]}`, label: NAMES[parts[0]] ?? "Back" }) : null;
}

/** Two addresses are the same place when only a filter, a tab or a page number
 *  differs: going back should leave the place, not undo the last filter. */
export function placeKey(path: string, q: URLSearchParams) {
  const p = path.replace(/^\/s\/[^/]+/, "") || "/";
  const keep = p === "/settings" ? ["s"] : p === "/homework" || p === "/assessment" ? ["c"] : p === "/attendance/register" ? ["c", "s"] : p.startsWith("/archives/") ? ["s"] : p === "/analytics" ? (q.get("l") === "first" ? ["l"] : []) : [];
  return p + keep.map((k) => `|${q.get(k) ?? ""}`).join("");
}
