import assert from "node:assert/strict";
import { above, placeKey } from "./where";
const up = (u: string) => { const [p, q] = u.split("?"); return above(p, new URLSearchParams(q))?.href ?? null; };
for (const [page, to] of [
  ["/", null], ["/students", null], ["/analytics?s=money", null], ["/settings", null], ["/assessment", null], ["/platform/schools", null],
  ["/students/new", "/students"], ["/students/import", "/students"], ["/students/abc", "/students"], ["/students/abc/report/t1", "/students/abc"],
  ["/children/abc", "/"], ["/settings?s=classes", "/settings"], ["/settings/timetable", "/settings"], ["/fees/invoice/9", "/fees"], ["/fees/setup", "/fees"],
  ["/assessment?c=1", "/assessment"], ["/assessment/matrix", "/assessment"], ["/assessment/1/2", "/assessment"], ["/assessment/skills/1", "/assessment"],
  ["/attendance/1", "/attendance"], ["/attendance/register", "/attendance"], ["/attendance/register?c=1", "/attendance/register"], ["/attendance/register?c=1&s=2", "/attendance/register?c=1"],
  ["/admissions/1/offer", "/admissions/1"], ["/admissions/new", "/admissions"], ["/archives/t1?s=fees", "/archives/t1"], ["/archives/t1", "/archives"],
  ["/s/hope/students/abc", "/s/hope/students"], ["/s/hope", null], ["/platform/schools/1", "/platform/schools"], ["/platform/financials/schools/1", "/platform/financials/schools"],
] as const) assert.equal(up(page), to, page);
assert.equal(placeKey("/students", new URLSearchParams("q=ama&page=2")), placeKey("/s/hope/students", new URLSearchParams()));
assert.notEqual(placeKey("/settings", new URLSearchParams("s=classes")), placeKey("/settings", new URLSearchParams()));
console.log("where: ok");
