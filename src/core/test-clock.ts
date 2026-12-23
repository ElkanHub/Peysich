import { eq } from "drizzle-orm";
import { db } from "@/db";
import { academicYears, schools, terms } from "@/db/schema";
import { addIsoDays, mondayOf, realToday } from "./calendar";
import { buildTermArchive } from "./term-archive";
import { CORRECTION_DAYS, examStart, type PlanDate } from "./term-phase";
import { summarise, sweepSchool, type TermRow } from "./terms";

/* Moving a test school through time (settings.testDate, read by core/clock.ts).
 * Only ever for schools.is_test — the action checks, and clock.ts ignores a
 * test date on any other school. */

export type Jump = { key: string; label: string; what: string; date: string };

const nextSchoolDay = (iso: string) => { let d = iso; while ([0, 6].includes(new Date(d + "T12:00:00Z").getUTCDay())) d = addIsoDays(d, 1); return d; };

/** The days worth looking at in a term, one tap each. */
export function jumpsFor(term: Pick<TermRow, "name" | "startsAt" | "endsAt">, plan: PlanDate[], next: Pick<TermRow, "name" | "startsAt"> | null, prev: Pick<TermRow, "name" | "startsAt"> | null = null): Jump[] {
  const get = (k: string) => plan.find((p) => p.kind === k);
  const mid = get("midterm"), sc = get("scores_due"), ex = examStart(term, plan);
  const out: Jump[] = [
    { key: "opening", label: "First week", what: "Admissions and bills", date: nextSchoolDay(addIsoDays(term.startsAt, 1)) },
    { key: "teaching", label: "A normal week", what: "Registers and homework", date: addIsoDays(mondayOf(term.startsAt), 29) },
  ];
  if (mid) out.push({ key: "midterm", label: "Mid-term break", what: "No registers", date: mid.startsOn });
  out.push({ key: "exams", label: "Exam week", what: "Scores are asked for", date: nextSchoolDay(addIsoDays(ex, 1)) });
  const late = sc && nextSchoolDay(addIsoDays(sc.startsOn, 1));
  if (late && late < term.endsAt) out.push({ key: "late", label: "Scores late", what: "The day after they were due", date: late });
  out.push({ key: "last", label: "Last day", what: "Report cards go out", date: term.endsAt });
  out.push({ key: "ended", label: "Term has ended", what: "Corrections, then close it", date: addIsoDays(term.endsAt, 4) });
  out.push({ key: "overdue", label: "Never closed", what: "Three weeks of corrections are over", date: addIsoDays(term.endsAt, CORRECTION_DAYS + 2) });
  if (next) out.push({ key: "next", label: `${next.name} begins`, what: "It opens by itself", date: next.startsAt });
  if (prev) out.push({ key: "prev", label: `Back to ${prev.name}`, what: "Its first week", date: nextSchoolDay(addIsoDays(prev.startsAt, 1)) });
  return out;
}

/** Put every term in the state it should have on a day: earlier ones closed,
 *  the one running open, later ones waiting. Between terms the last one stays
 *  as it was, unless `leaveOpen` says it was never closed. */
export async function alignTerms(schoolId: string, date: string, leaveOpen?: string) {
  const all = (await db.select().from(terms).where(eq(terms.schoolId, schoolId))).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const running = (leaveOpen ? all.find((t) => t.id === leaveOpen) : undefined) ?? all.find((t) => t.startsAt <= date && t.endsAt >= date);
  const last = running ?? [...all].reverse().find((t) => t.endsAt < date);
  for (const t of all) {
    const now = new Date();
    if (t === running) {
      await db.update(terms).set({ openedAt: t.openedAt ?? now, closedAt: null, scoresLocked: false, isCurrent: true }).where(eq(terms.id, t.id));
    } else if (last && t.startsAt > last.startsAt) {
      await db.update(terms).set({ openedAt: null, closedAt: null, scoresLocked: false, isCurrent: false }).where(eq(terms.id, t.id));
    } else if (t === last) {
      await db.update(terms).set({ openedAt: t.openedAt ?? now, isCurrent: !t.closedAt }).where(eq(terms.id, t.id));
    } else if (!t.closedAt) {
      // closed as the button would, with its summary and its archive, but nobody is told
      const summary = t.closeSummary ?? await summarise(schoolId, t);
      await db.update(terms).set({ openedAt: t.openedAt ?? now, closedAt: now, closedBy: t.closedBy ?? "Test date", scoresLocked: true, closeSummary: summary, isCurrent: false })
        .where(eq(terms.id, t.id));
      await buildTermArchive(schoolId, t.id);
    }
  }
  // the year that is running is the current one; a year with an unclosed term is not closed
  const after = await db.select().from(terms).where(eq(terms.schoolId, schoolId));
  const years = await db.select().from(academicYears).where(eq(academicYears.schoolId, schoolId));
  for (const y of years) {
    const done = after.filter((t) => t.yearId === y.id).every((t) => t.closedAt);
    await db.update(academicYears).set({ isCurrent: y.id === last?.yearId, closedAt: done ? y.closedAt ?? new Date() : null }).where(eq(academicYears.id, y.id));
  }
}

/** Set (or clear, with null) the test date and live through that morning. */
export async function moveClock(school: { id: string; status: string; isTest: boolean; settings: unknown }, date: string | null, leaveOpen?: string) {
  if (!school.isTest) throw new Error("Only a test school can have a test date.");
  const { testDate: _old, ...rest } = (school.settings ?? {}) as Record<string, unknown>; void _old;
  await db.update(schools).set({ settings: date ? { ...rest, testDate: date } : rest }).where(eq(schools.id, school.id));
  await alignTerms(school.id, date ?? realToday(), leaveOpen);
  // the morning's reminders, so they show in the app; back on the real date the daily sweep does them
  if (date) await sweepSchool(school, date);
}

