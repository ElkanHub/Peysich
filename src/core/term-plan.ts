import { cache } from "react";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { classes, componentScores, feeInvoices, reportCards, students, termDates } from "@/db/schema";
import { getStructure } from "./academics";
import { getHolidayMap, isWeekend } from "./calendar";
import { listTerms, type TermRow } from "./terms";
import { yearEndOf } from "./year-end";
import { PLAN_KINDS, type Facts, type PlanDate, type PlanKind } from "./term-phase";

/** The plan of one term, in the order the dates are listed. */
export const getPlan = cache(async (termId: string): Promise<PlanDate[]> => {
  const rows = await db.select().from(termDates).where(eq(termDates.termId, termId));
  return PLAN_KINDS.flatMap((k) => rows.filter((r) => r.kind === k)
    .map((r) => ({ kind: r.kind as PlanKind, startsOn: r.startsOn, endsOn: r.endsOn })));
});

/** The term after this one, when the school has set it. */
export async function nextTermOf(schoolId: string, t: Pick<TermRow, "startsAt">) {
  return [...await listTerms(schoolId)].reverse().find((x) => x.state === "upcoming" && x.startsAt > t.startsAt) ?? null;
}

/** The class × subject score sheets of a term and which are unfinished. A sheet
 *  is finished when every child in the class has an EXAM mark (or was marked
 *  absent): class tests alone do not make a report card. A section with no exam
 *  test counts any mark. Preschool is skills, not marks. */
export const scoreSheetStatus = cache(async (schoolId: string, termId: string) => {
  const [S, cls, rosters, entered] = await Promise.all([
    getStructure(schoolId),
    db.select().from(classes).where(eq(classes.schoolId, schoolId)),
    db.select({ classId: students.classId, n: sql<number>`count(*)` }).from(students)
      .where(and(eq(students.schoolId, schoolId), eq(students.status, "active"))).groupBy(students.classId),
    db.select({ classId: componentScores.classId, subjectId: componentScores.subjectId, componentId: componentScores.componentId, n: sql<number>`count(distinct ${componentScores.studentId})` })
      .from(componentScores).where(and(eq(componentScores.schoolId, schoolId), eq(componentScores.termId, termId)))
      .groupBy(componentScores.classId, componentScores.subjectId, componentScores.componentId),
  ]);
  const size = new Map(rosters.map((r) => [r.classId, Number(r.n)]));
  const exams = new Set(S.components.filter((c) => c.isExam).map((c) => c.id));
  const hasExam = new Set(S.components.filter((c) => c.isExam).map((c) => c.section));
  const have = new Map<string, number>();
  for (const e of entered) {
    const c = S.classById.get(e.classId);
    if (!c || (hasExam.has(S.sectionOfClass(c)) && !exams.has(e.componentId))) continue;
    const k = `${e.classId}:${e.subjectId}`;
    have.set(k, Math.max(have.get(k) ?? 0, Number(e.n)));
  }
  const sheets = cls.flatMap((c) => S.sectionOfClass(c) === "preschool" || !size.get(c.id) ? []
    : S.effectiveSubjectIds(c.id).map((subjectId) => ({ classId: c.id, subjectId, teacherId: S.teacherFor(c.id, subjectId) ?? null })));
  return { sheets, have, missing: sheets.filter((x) => (have.get(`${x.classId}:${x.subjectId}`) ?? 0) < (size.get(x.classId) ?? 0)) };
});

export async function isSchoolDay(schoolId: string, iso: string) {
  return !isWeekend(iso) && !(await getHolidayMap(schoolId)).has(iso);
}

/** Everything needsToday() decides from. */
export async function termFacts(schoolId: string, term: Pick<TermRow, "id" | "startsAt" | "endsAt">, today: string, registersUnmarked: number): Promise<Facts> {
  const next = await nextTermOf(schoolId, term);
  const [[st], [bills], [late], [rc], sheets, schoolDay, nextPlan, end] = await Promise.all([
    db.select({ n: sql<number>`count(*)` }).from(students).where(and(eq(students.schoolId, schoolId), eq(students.status, "active"))),
    db.select({ n: sql<number>`count(*)` }).from(feeInvoices).where(and(eq(feeInvoices.schoolId, schoolId), eq(feeInvoices.termId, term.id))),
    db.select({ n: sql<number>`count(*)`, p: sql<number>`coalesce(sum(${feeInvoices.totalPesewas} - ${feeInvoices.paidPesewas}), 0)` }).from(feeInvoices)
      .where(and(eq(feeInvoices.schoolId, schoolId), eq(feeInvoices.termId, term.id),
        sql`${feeInvoices.paidPesewas} < ${feeInvoices.totalPesewas}`, sql`${feeInvoices.dueDate} < ${today}`)),
    db.select({ n: sql<number>`count(*)` }).from(reportCards).where(and(eq(reportCards.termId, term.id), eq(reportCards.published, true))),
    scoreSheetStatus(schoolId, term.id), isSchoolDay(schoolId, today), next ? getPlan(next.id) : [], yearEndOf(schoolId),
  ]);
  return {
    schoolDay: schoolDay && today >= term.startsAt && today <= term.endsAt, registersUnmarked,
    students: Number(st.n), bills: Number(bills.n), overdueCount: Number(late.n), overduePesewas: Number(late.p),
    sheets: sheets.sheets.length, sheetsMissing: sheets.missing.length, reportsOut: Number(rc.n), nextPlanned: nextPlan.length > 0, yearToClose: end.ok,
  };
}

/** Save a term's plan whole: what is not in it is removed. */
export async function savePlan(schoolId: string, termId: string, plan: PlanDate[]) {
  const { uid } = await import("@/lib/utils");
  await db.transaction(async (tx) => {
    await tx.delete(termDates).where(and(eq(termDates.termId, termId), eq(termDates.schoolId, schoolId)));
    if (plan.length) await tx.insert(termDates).values(plan.map((p) => ({ id: uid(), schoolId, termId, ...p })));
  });
}

/** The plans of several terms at once (the calendar, the archive). */
export async function plansOf(termIds: string[]) {
  return termIds.length ? db.select().from(termDates).where(inArray(termDates.termId, termIds)) : [];
}
