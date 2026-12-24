import { cache } from "react";
import { and, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { assignments, attendanceRecords, classes, enrollments, feeInvoiceLines, feeInvoices, feePayments, levels, students } from "@/db/schema";
import { sectionOf, type Section } from "@/core/academics";
import { getHolidayMap, schoolDaysBetween } from "@/core/calendar";
import { schoolTodayById } from "@/core/clock";
import { listTerms } from "@/core/terms";
import type { DayRow, Kid } from "./math";

/* One term of the school, a record per child, read live and in one go. Every
 * analytics section, list and download is worked out from this and nothing
 * else (math.ts), whichever class or part of the school is being looked at. */

export type Cls = { id: string; name: string; levelId: string; level: string; section: Section; teacherId: string | null };
export type Facts = NonNullable<Awaited<ReturnType<typeof termFactsOf>>>;

export const classesOf = cache(async (schoolId: string): Promise<Cls[]> =>
  (await db.select({ id: classes.id, name: classes.name, levelId: levels.id, level: levels.name, code: levels.code, teacherId: classes.classTeacherId, master: classes.formMasterId })
    .from(classes).innerJoin(levels, eq(classes.levelId, levels.id)).where(eq(classes.schoolId, schoolId)).orderBy(levels.sortOrder, classes.name))
    .map(({ code, master, teacherId, ...c }) => ({ ...c, teacherId: master ?? teacherId, section: sectionOf(code) })));

export const termFactsOf = cache(async (schoolId: string, termId: string) => {
  const all = await listTerms(schoolId), term = all.find((t) => t.id === termId);
  if (!term) return null;
  const today = await schoolTodayById(schoolId);
  const live = term.state !== "closed", started = term.state === "open" || term.state === "ended";
  const mine = and(eq(attendanceRecords.schoolId, schoolId), eq(attendanceRecords.termId, termId));

  const [enrolled, loose, register, dayRows, lastDays, bills, brought, pays, marks, cls, holidays, homework] = await Promise.all([
    // the class of the year being looked at, not where the child sits today
    db.select({ id: students.id, f: students.firstName, l: students.lastName, sex: students.sex, status: students.status, classId: enrollments.classId })
      .from(enrollments).innerJoin(students, eq(students.id, enrollments.studentId))
      .where(and(eq(enrollments.schoolId, schoolId), eq(enrollments.yearId, term.yearId), sql`${students.status} <> 'draft'`)),
    term.year.isCurrent ? db.select({ id: students.id, f: students.firstName, l: students.lastName, sex: students.sex, status: students.status, classId: students.classId })
      .from(students).leftJoin(enrollments, and(eq(enrollments.studentId, students.id), eq(enrollments.yearId, term.yearId)))
      .where(and(eq(students.schoolId, schoolId), eq(students.status, "active"), isNull(enrollments.id))) : [],
    db.select({ id: attendanceRecords.studentId, days: sql<number>`count(*)::int`, absent: sql<number>`(count(*) filter (where ${attendanceRecords.status} = 'absent'))::int`,
      late: sql<number>`(count(*) filter (where ${attendanceRecords.status} = 'late'))::int`, lastIn: sql<string | null>`max(${attendanceRecords.date}) filter (where ${attendanceRecords.status} <> 'absent')` })
      .from(attendanceRecords).where(mine).groupBy(attendanceRecords.studentId),
    db.select({ classId: attendanceRecords.classId, date: attendanceRecords.date, n: sql<number>`count(*)::int`, absent: sql<number>`(count(*) filter (where ${attendanceRecords.status} = 'absent'))::int`,
      late: sql<number>`(count(*) filter (where ${attendanceRecords.status} = 'late'))::int` })
      .from(attendanceRecords).where(mine).groupBy(attendanceRecords.classId, attendanceRecords.date),
    // the days each child missed at the very end: enough to say "away 4 days in a row"
    started ? db.execute<{ id: string; n: number }>(sql`
      select a.student_id as id, count(*)::int as n from attendance_records a
      where a.school_id = ${schoolId} and a.term_id = ${termId} and a.status = 'absent' and a.date > coalesce((
        select max(b.date) from attendance_records b where b.school_id = ${schoolId} and b.student_id = a.student_id and b.term_id = ${termId} and b.status <> 'absent'), '1900-01-01')
      group by 1`) : [],
    db.select({ id: feeInvoices.studentId, total: feeInvoices.totalPesewas, paid: feeInvoices.paidPesewas, due: feeInvoices.dueDate })
      .from(feeInvoices).where(and(eq(feeInvoices.schoolId, schoolId), eq(feeInvoices.termId, termId))),
    db.select({ id: feeInvoices.studentId, p: sql<number>`sum(${feeInvoiceLines.amountPesewas})::int` }).from(feeInvoiceLines)
      .innerJoin(feeInvoices, eq(feeInvoices.id, feeInvoiceLines.invoiceId))
      .where(and(eq(feeInvoices.schoolId, schoolId), eq(feeInvoices.termId, termId), eq(feeInvoiceLines.source, "carry_forward"))).groupBy(feeInvoices.studentId),
    db.select({ id: feeInvoices.studentId, pesewas: feePayments.amountPesewas, method: feePayments.method, at: feePayments.createdAt }).from(feePayments)
      .innerJoin(feeInvoices, eq(feeInvoices.id, feePayments.invoiceId))
      .where(and(eq(feePayments.schoolId, schoolId), eq(feeInvoices.termId, termId), isNull(feePayments.voidedAt))),
    // the report card's own sum (tests rounded, exam rounded), over the weight of
    // the tests that class has actually sat: before the exam, 32 out of a possible
    // 40 is 80%, not a failing 32. A test counts once half the class has a mark in
    // it; one exam typed in early must not turn everyone else's into a zero
    db.execute<{ id: string; subject: string; got: number; of: number }>(sql`
      with x as (
        select c.student_id, c.class_id, c.subject_id, c.component_id, k.weight, k.is_exam,
          (c.raw::numeric / nullif(coalesce(s.out_of, 100), 0)) * k.weight as conv
        from component_scores c join assessment_components k on k.id = c.component_id
        left join score_sheets s on s.term_id = c.term_id and s.class_id = c.class_id and s.subject_id = c.subject_id and s.component_id = c.component_id
        where c.school_id = ${schoolId} and c.term_id = ${termId}),
      n as (select class_id, subject_id, component_id, weight, count(*) as n from x group by 1, 2, 3, 4),
      sat as (select *, sum(weight) over (partition by class_id, subject_id)::int as of from (
        select *, max(n) over (partition by class_id, subject_id) as most from n) m where n * 2 >= most)
      select x.student_id as id, x.subject_id as subject, sat.of,
        (round(coalesce(sum(conv) filter (where not is_exam), 0)) + round(coalesce(sum(conv) filter (where is_exam), 0)))::float8 as got
      from x join sat on sat.class_id = x.class_id and sat.subject_id = x.subject_id and sat.component_id = x.component_id
      group by 1, 2, 3`),
    classesOf(schoolId), getHolidayMap(schoolId),
    db.select({ classId: assignments.classId, subjectId: assignments.subjectId, n: sql<number>`count(*)::int` }).from(assignments)
      .where(and(eq(assignments.schoolId, schoolId), gte(assignments.createdAt, new Date(term.startsAt + "T00:00:00Z")), lte(assignments.createdAt, new Date(term.endsAt + "T23:59:59Z"))))
      .groupBy(assignments.classId, assignments.subjectId),
  ]);

  const kids = new Map<string, Kid>();
  for (const s of [...enrolled, ...loose]) if (s.classId) kids.set(s.id, { id: s.id, name: `${s.f} ${s.l}`, classId: s.classId, sex: s.sex, status: s.status,
    days: 0, absent: 0, late: 0, lastIn: null, streak: 0, billed: null, brought: 0, paid: 0, due: null, marks: new Map() });
  // a record for a child who is on no roll that year (left before rolls were kept) has no class to stand in
  for (const r of register) { const k = kids.get(r.id); if (k) Object.assign(k, { days: r.days, absent: r.absent, late: r.late, lastIn: r.lastIn }); }
  for (const r of lastDays) { const k = kids.get(r.id); if (k) k.streak = r.n; }
  for (const b of bills) { const k = kids.get(b.id); if (k) Object.assign(k, { billed: b.total, paid: b.paid, due: b.due }); }
  for (const b of brought) { const k = kids.get(b.id); if (k) k.brought = b.p; }
  for (const m of marks) if (m.of > 0) kids.get(m.id)?.marks.set(m.subject, Math.min(100, (Number(m.got) / m.of) * 100));

  // the days each register should have been marked: from the first one any class marked, to yesterday
  const first = dayRows.reduce<string | null>((a, r) => (!a || r.date < a ? r.date : a), null);
  const until = live && today <= term.endsAt ? new Date(Date.parse(today) - 864e5).toISOString().slice(0, 10) : term.endsAt;
  const due = first ? schoolDaysBetween(first > term.startsAt ? first : term.startsAt, until, holidays) : [];
  const i = all.findIndex((t) => t.id === termId);
  const before = all.slice(i + 1).find((t) => t.openedAt) ?? null; // newest first

  return {
    schoolId, term, today, /** not closed yet */ live, started, before, classes: cls, registerDays: due,
    kids: [...kids.values()].sort((a, b) => a.name.localeCompare(b.name)), days: dayRows as DayRow[],
    pays: pays.map((p) => ({ id: p.id, pesewas: p.pesewas, method: p.method, date: p.at.toISOString().slice(0, 10) })), homework,
  };
});

/** Part of the school: everything, a section ("jhs"), or one class. */
export function within(f: Facts, scope: string) {
  const ids = new Set(f.classes.filter((c) => !scope || c.section === scope || c.id === scope).map((c) => c.id));
  const kids = f.kids.filter((k) => ids.has(k.classId)), who = new Set(kids.map((k) => k.id));
  return { ...f, classes: f.classes.filter((c) => ids.has(c.id)), kids, days: f.days.filter((d) => ids.has(d.classId)), pays: f.pays.filter((p) => who.has(p.id)), homework: f.homework.filter((h) => ids.has(h.classId)) };
}

/** The term before, for the SAME children. After a new year begins "Basic 3" is
 *  other children, so a class is compared with where its own children were, not
 *  with whoever sat in the room. Day-by-day rows only follow within one year. */
export function beforeFor(prev: Facts, now: Facts, scope: string): Facts {
  const at = new Map(now.kids.map((k) => [k.id, k.classId])), sameYear = prev.term.yearId === now.term.yearId;
  const kids = prev.kids.filter((k) => !scope || at.has(k.id)).map((k) => ({ ...k, classId: at.get(k.id) ?? "" })), who = new Set(kids.map((k) => k.id)), rooms = new Set(now.classes.map((c) => c.id));
  return { ...prev, classes: now.classes, kids, days: scope ? (sameYear ? prev.days.filter((d) => rooms.has(d.classId)) : []) : prev.days, pays: prev.pays.filter((p) => who.has(p.id)) };
}

/** Who has been on the roll each year: joins, leaves and who came back. */
export const rollOf = cache(async (schoolId: string) => {
  const [rows, kids] = await Promise.all([
    db.select({ y: enrollments.yearId, s: enrollments.studentId, c: enrollments.classId, st: enrollments.status }).from(enrollments).where(eq(enrollments.schoolId, schoolId)),
    db.select({ id: students.id, f: students.firstName, l: students.lastName, status: students.status, classId: students.classId, joined: students.admittedOn, made: students.createdAt,
      left: students.exitDate, why: students.exitReason, to: students.exitDestination }).from(students)
      .where(and(eq(students.schoolId, schoolId), inArray(students.status, ["active", "left", "alumni"]))),
  ]);
  return { rows, kids };
});
