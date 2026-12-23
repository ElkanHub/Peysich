/** The term plan — run: pnpm run check:plan. Pure: no database. */
import assert from "node:assert/strict";
process.env.DATABASE_URL ??= "postgres://check:check@localhost:5432/check"; // never connected to
const { suggestPlan, planProblem, termPhase, needsToday, planReminders, upcoming, splitYear, parentText, examStart } = await import("./term-phase");
const { isWeekend, addIsoDays } = await import("./calendar");
const { schoolToday, normContact } = await import("./clock");
const { isGsm } = await import("@/messaging/sms-parts");
import type { Facts, PlanDate, TermLike } from "./term-phase";

const T = (state: TermLike["state"] = "open"): TermLike => ({ name: "Term 1", startsAt: "2026-09-08", endsAt: "2026-12-17", state });
const plan = suggestPlan(T());
const at = (k: string) => plan.find((p) => p.kind === k)!;

// the suggestion is whole, valid, on school days, and mid-term sits before exams
assert.equal(plan.length, 5);
assert.equal(planProblem(T(), plan), "");
assert.ok(plan.every((p) => !isWeekend(p.startsOn) && !isWeekend(p.endsOn)), JSON.stringify(plan));
assert.ok(at("midterm").endsOn < at("exams").startsOn && at("exams").startsOn <= at("scores_due").startsOn && at("scores_due").startsOn <= at("reports_due").startsOn);
// every plausible term gets a valid suggestion, whatever weekday it starts or ends on
for (let i = 0; i < 40; i++) for (const len of [20, 45, 60, 75, 100, 118]) {
  const t = { name: "T", startsAt: addIsoDays("2026-09-01", i), endsAt: addIsoDays("2026-09-01", i + len) };
  assert.equal(planProblem(t, suggestPlan(t)), "", `${t.startsAt}..${t.endsAt} ${JSON.stringify(suggestPlan(t))}`);
}
assert.equal(suggestPlan({ startsAt: "2026-09-07", endsAt: "2026-10-09" }).some((p) => p.kind === "midterm"), false);

assert.equal(suggestPlan({ startsAt: "2027-01-12", endsAt: "2027-04-08" }, (d) => d === "2027-03-29").find((p) => p.kind === "exams")!.startsOn, "2027-03-30");

// broken plans are refused in words
const swap = (k: string, a: string, b = a) => plan.map((p) => p.kind === k ? { ...p, startsOn: a, endsOn: b } : p) as PlanDate[];
assert.match(planProblem(T(), swap("midterm", "2026-12-20")), /inside Term 1/);
assert.match(planProblem(T(), swap("midterm", at("exams").startsOn)), /overlap/);
assert.match(planProblem(T(), swap("scores_due", "2026-10-01")), /before exams/);
assert.match(planProblem(T(), swap("exams", "2026-12-10", "2026-12-08")), /before the first/);

// the phases, in order
const ph = (d: string, s: TermLike["state"] = "open") => termPhase(T(s), plan, d);
assert.equal(ph("2026-09-09"), "opening");
assert.equal(ph("2026-10-06"), "teaching");
assert.equal(ph(at("midterm").startsOn), "midterm");
assert.equal(ph(addIsoDays(at("midterm").endsOn, 1)), "teaching");
assert.equal(ph(at("exams").startsOn), "exams");
assert.equal(ph("2026-12-17"), "closing");
assert.equal(ph("2026-12-20", "ended"), "ended");
assert.equal(ph("2027-01-20", "ended"), "overdue");
assert.equal(ph("2026-12-20", "closed"), "closed");
assert.equal(termPhase(T(), [], examStart(T(), [])), "exams"); // no plan: still knows

// what Home asks for follows the phase
const F: Facts = { schoolDay: true, registersUnmarked: 4, students: 200, bills: 200, overdueCount: 9, overduePesewas: 90000, sheets: 90, sheetsMissing: 60, reportsOut: 0 };
const keys = (d: string, s: TermLike["state"] = "open", f: Partial<Facts> = {}, p = plan) => needsToday(T(s), p, d, { ...F, ...f }, null).map((n) => n.key);
assert.deepEqual(keys("2026-10-06"), ["registers", "fees"], "no scores asked in week 5");
assert.deepEqual(keys(at("midterm").startsOn, "open", { schoolDay: false }), ["fees"], "no registers in the break");
assert.ok(keys("2026-10-06", "open", {}, []).includes("plan"));
assert.ok(keys("2026-09-09", "open", { bills: 0 }).includes("bills"));
assert.ok(keys(at("exams").startsOn).includes("scores"));
assert.equal(keys(addIsoDays(at("scores_due").startsOn, 1))[1], "scores", "late scores come right after registers");
assert.deepEqual(keys("2026-12-20", "ended"), ["scores", "reports", "close", "fees"]);
assert.deepEqual(keys("2027-01-20", "ended"), ["close", "fees"]);
assert.deepEqual(keys("2026-12-20", "closed"), ["year"]);
assert.deepEqual(needsToday(T("closed"), plan, "2026-12-20", F, { name: "Term 2", startsAt: "2027-01-11" }).map((n) => n.key), ["next"]);
assert.deepEqual(needsToday(T("closed"), plan, "2026-12-20", { ...F, nextPlanned: true, yearToClose: true }, { name: "Term 1", startsAt: "2027-09-07" }).map((n) => n.key), ["year"]);
assert.deepEqual(needsToday(T("closed"), plan, "2026-12-20", { ...F, nextPlanned: true }, { name: "Term 2", startsAt: "2027-01-11" }), []);

// reminders go out once each, on their day
const all = Array.from({ length: 101 }, (_, i) => planReminders(T(), plan, addIsoDays("2026-09-08", i))).flat();
assert.equal(all.length, 4, JSON.stringify(all));
assert.equal(planReminders(T("closed"), plan, addIsoDays(at("scores_due").startsOn, 1)).length, 0);

// the next date, and texts that stay cheap as SMS
assert.equal(upcoming(T(), plan, "2026-09-09")[0].label, "PTA meeting");
assert.ok(upcoming(T(), plan, at("midterm").endsOn)[0].now);
for (const k of ["pta", "midterm", "exams", "reports_due", "vacation"] as const) {
  const x = parentText(k, T(), plan, { name: "Term 2", startsAt: "2027-01-11" });
  assert.ok(x && isGsm(x), x);
}
assert.ok(all.every((r) => isGsm(r.text)));

// a year splits into three terms with holidays between them
const y = splitYear("2026-09-07", "2027-07-30");
assert.ok(y[0].endsAt < y[1].startsAt && y[1].endsAt < y[2].startsAt && y[2].endsAt === "2027-07-30" && y.every((t) => !isWeekend(t.startsAt)));

// only a test school can stand on another day
assert.equal(schoolToday({ isTest: true, settings: { testDate: "2026-12-01" } }), "2026-12-01");
assert.equal(schoolToday({ isTest: false, settings: { testDate: "2026-12-01" } }), new Date().toISOString().slice(0, 10));
assert.equal(schoolToday({ isTest: true, settings: { testDate: "x" } }), new Date().toISOString().slice(0, 10));
assert.equal(normContact("+233 59 337 1288"), normContact("0593371288"));
console.log("plan: ok");
