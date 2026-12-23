import { cache } from "react";
import { and, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { academicYears, attendanceRecords, classes, componentScores, enrollments, students } from "@/db/schema";

/* ─────────────────────────────────────────────────────────────────────────
 * Which class a child was in, WHEN. students.classId is only where they sit
 * today; at the end of a year everybody moves. Anything that shows a term
 * asks here, never students.classId, or last year's book fills with this
 * year's children.
 *   the truth: enrollments (one row per child per year)
 *   plus: whoever has a mark or a register in that class that term (moved
 *   class mid-year, or left), and for the running year anyone not yet enrolled
 * ──────────────────────────────────────────────────────────────────────── */

type TermKey = { id: string; yearId: string; startsAt: string; endsAt: string };
export type OnRoll = { id: string; firstName: string; lastName: string; admissionNo: string; status: string };

const yearIsCurrent = cache(async (yearId: string) =>
  (await db.select({ c: academicYears.isCurrent }).from(academicYears).where(eq(academicYears.id, yearId)))[0]?.c ?? false);

/** Everyone who sat in a class during a term, by surname. */
export async function rosterOf(schoolId: string, classId: string, term: TermKey): Promise<OnRoll[]> {
  const cols = { id: students.id, firstName: students.firstName, lastName: students.lastName, admissionNo: students.admissionNo, status: students.status };
  const current = await yearIsCurrent(term.yearId);
  const [enrolled, marked, scored, loose] = await Promise.all([
    db.select({ id: enrollments.studentId }).from(enrollments)
      .where(and(eq(enrollments.schoolId, schoolId), eq(enrollments.yearId, term.yearId), eq(enrollments.classId, classId))),
    db.selectDistinct({ id: attendanceRecords.studentId }).from(attendanceRecords)
      .where(and(eq(attendanceRecords.schoolId, schoolId), eq(attendanceRecords.classId, classId),
        gte(attendanceRecords.date, term.startsAt), lte(attendanceRecords.date, term.endsAt))),
    db.selectDistinct({ id: componentScores.studentId }).from(componentScores)
      .where(and(eq(componentScores.schoolId, schoolId), eq(componentScores.termId, term.id), eq(componentScores.classId, classId))),
    current ? db.select({ id: students.id }).from(students)
      .leftJoin(enrollments, and(eq(enrollments.studentId, students.id), eq(enrollments.yearId, term.yearId)))
      .where(and(eq(students.schoolId, schoolId), eq(students.classId, classId), eq(students.status, "active"), isNull(enrollments.id))) : [],
  ]);
  const ids = [...new Set([...enrolled, ...marked, ...scored, ...loose].map((x) => x.id))];
  if (!ids.length) return [];
  return db.select(cols).from(students)
    .where(and(eq(students.schoolId, schoolId), inArray(students.id, ids), sql`${students.status} <> 'draft'`))
    .orderBy(students.lastName, students.firstName);
}

/** The class each of these children sat in that term: child → class id. */
export async function classesDuring(schoolId: string, studentIds: string[], term: TermKey): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!studentIds.length) return out;
  const [enr, marks, current] = await Promise.all([
    db.select({ s: enrollments.studentId, c: enrollments.classId }).from(enrollments)
      .where(and(eq(enrollments.yearId, term.yearId), inArray(enrollments.studentId, studentIds))),
    db.selectDistinctOn([attendanceRecords.studentId], { s: attendanceRecords.studentId, c: attendanceRecords.classId }).from(attendanceRecords)
      .where(and(eq(attendanceRecords.schoolId, schoolId), inArray(attendanceRecords.studentId, studentIds), eq(attendanceRecords.termId, term.id)))
      .orderBy(attendanceRecords.studentId, sql`${attendanceRecords.date} desc`),
    yearIsCurrent(term.yearId),
  ]);
  if (current) for (const s of await db.select({ s: students.id, c: students.classId }).from(students).where(inArray(students.id, studentIds)))
    if (s.c) out.set(s.s, s.c);
  // what was recorded beats the guess, the year's enrolment beats both
  for (const m of marks) out.set(m.s, m.c);
  for (const e of enr) out.set(e.s, e.c);
  return out;
}

export const classDuring = async (schoolId: string, studentId: string, term: TermKey) =>
  (await classesDuring(schoolId, [studentId], term)).get(studentId) ?? null;

/** Every term a child has been in the school, newest first, with the class. */
export async function schoolingOf(studentId: string) {
  return db.select({ yearId: academicYears.id, year: academicYears.name, startsAt: academicYears.startsAt,
    classId: enrollments.classId, className: classes.name, status: enrollments.status })
    .from(enrollments).innerJoin(academicYears, eq(enrollments.yearId, academicYears.id))
    .innerJoin(classes, eq(enrollments.classId, classes.id))
    .where(eq(enrollments.studentId, studentId)).orderBy(sql`${academicYears.startsAt} desc`);
}

/** Keep this year's enrolment in step when the office changes a child's class. */
export async function moveClass(schoolId: string, studentId: string, classId: string) {
  const [y] = await db.select({ id: academicYears.id }).from(academicYears)
    .where(and(eq(academicYears.schoolId, schoolId), eq(academicYears.isCurrent, true)));
  if (!y) return;
  const { uid } = await import("@/lib/utils");
  await db.insert(enrollments).values({ id: uid(), schoolId, studentId, yearId: y.id, classId })
    .onConflictDoUpdate({ target: [enrollments.studentId, enrollments.yearId], set: { classId } });
}
