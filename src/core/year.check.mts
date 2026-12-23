/** The year end — run: pnpm run check:year. Pure: no database. */
import assert from "node:assert/strict";
import { datesProblem, nextYearDates, nextYearName, yearEnd, type YearTerm } from "./year";
const Y = [{ id: "a", name: "2025/2026", startsAt: "2025-09-02" }, { id: "b", name: "2026/2027", startsAt: "2026-09-08" }];
const t = (yearId: string, n: number, state: YearTerm["state"]): YearTerm => ({ id: `${yearId}${n}`, name: `Term ${n}`, yearId, state, startsAt: `${yearId === "a" ? 2025 : 2026}-0${n + 5}-01`, endsAt: `${yearId === "a" ? 2025 : 2026}-0${n + 5}-20` });
const no = new Set<string>();
// a year with terms still to come cannot be closed, however quiet the school is
let r = yearEnd([t("a", 1, "closed"), t("a", 2, "upcoming"), t("a", 3, "upcoming")], [Y[0]], no);
assert.ok(!r.ok && /Term 2 and Term 3/.test(r.why));
r = yearEnd([t("a", 1, "closed"), t("a", 2, "ended")], [Y[0]], no); assert.ok(!r.ok && /Close Term 2 first/.test(r.why));
r = yearEnd([1, 2, 3].map((n) => t("a", n, "closed")), [Y[0]], no); assert.ok(r.ok && r.year.id === "a" && r.next === null);
// next year's dates already made by hand: move into it, once
const both = [...[1, 2, 3].map((n) => t("a", n, "closed" as const)), ...[1, 2, 3].map((n) => t("b", n, "upcoming" as const))];
r = yearEnd(both, Y, no); assert.ok(r.ok && r.next?.id === "b");
r = yearEnd(both, Y, new Set(["b"])); assert.ok(!r.ok && /already closed/.test(r.why), "nobody moves up twice");
assert.ok(!yearEnd([], [], no).ok);
// dates
const s = (name: string, startsAt: string, endsAt: string) => ({ name, startsAt, endsAt });
assert.equal(datesProblem([s("Term 1", "2027-09-07", "2027-12-16"), s("Term 2", "2028-01-11", "2028-04-06")]), "");
assert.match(datesProblem([s("Term 1", "2027-09-07", "2027-12-16"), s("Term 2", "2027-12-01", "2028-04-06")]), /overlap/);
assert.match(datesProblem([s("Term 1", "2027-07-01", "2027-12-16")], [s("Term 3", "2027-05-01", "2027-07-29")]), /overlap/);
assert.match(datesProblem([s("Term 1", "2027-09-07", "2027-09-01")]), /ends before/);
assert.match(datesProblem([s("Term 1", "", "2027-09-01")]), /first and a last/);
const n = nextYearDates([s("Term 1", "2026-09-08", "2026-12-17")]);
assert.equal(n[0].startsAt, "2027-09-07"); assert.equal(new Date(n[0].startsAt).getUTCDay(), new Date("2026-09-08").getUTCDay());
assert.equal(nextYearName("2026/2027", "2026-09-08"), "2027/2028"); assert.equal(nextYearName("Year six", "2026-09-08"), "2027/2028");
console.log("year: ok");
