import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { attendanceRecords } from "@/db/schema";
import { termWeeks } from "./calendar";

/* Attendance over a term, added up in the database: a page asks for what it
 * shows, never for every mark of every child. */

type Span = { startsAt: string; endsAt: string };
const inSchool = sql<number>`count(*) filter (where ${attendanceRecords.status} <> 'absent')`;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);

export type ClassTerm = { classId: string; rate: number | null; absences: number; weeks: (number | null)[] };

/** Each class's term: the rate, the absences and one number a week. */
export async function classTerms(schoolId: string, term: Span, classIds?: string[], whole: Span = term): Promise<Map<string, ClassTerm>> {
  const monday = sql<string>`to_char(date_trunc('week', ${attendanceRecords.date}::timestamp), 'YYYY-MM-DD')`;
  const rows = await db.select({ c: attendanceRecords.classId, w: monday, a: inSchool, n: sql<number>`count(*)` }).from(attendanceRecords)
    .where(and(eq(attendanceRecords.schoolId, schoolId), gte(attendanceRecords.date, term.startsAt), lte(attendanceRecords.date, term.endsAt),
      classIds ? inArray(attendanceRecords.classId, classIds) : undefined))
    .groupBy(attendanceRecords.classId, sql`2`);
  const at = new Map(termWeeks(whole).map((w, i) => [w.monday, i])), len = at.size;
  const sum = new Map<string, { a: number; n: number; weeks: (number | null)[] }>();
  for (const r of rows) {
    const s = sum.get(r.c) ?? { a: 0, n: 0, weeks: Array(len).fill(null) };
    const a = Number(r.a), n = Number(r.n);
    s.a += a; s.n += n;
    const i = at.get(r.w); if (i !== undefined) s.weeks[i] = pct(a, n);
    sum.set(r.c, s);
  }
  return new Map([...sum].map(([classId, s]) => [classId, { classId, rate: pct(s.a, s.n), absences: s.n - s.a, weeks: s.weeks }]));
}

export type ChildTerm = { days: number; inSchool: number; absent: number; late: number; rate: number | null };

/** Each child's tally for the term in one class (or, without a class, in all). */
export async function childTerms(schoolId: string, term: Span, by: { classId?: string; studentIds?: string[] }): Promise<Map<string, ChildTerm>> {
  if (by.studentIds && !by.studentIds.length) return new Map();
  const rows = await db.select({ s: attendanceRecords.studentId, n: sql<number>`count(*)`,
    x: sql<number>`count(*) filter (where ${attendanceRecords.status} = 'absent')`, l: sql<number>`count(*) filter (where ${attendanceRecords.status} = 'late')` })
    .from(attendanceRecords)
    .where(and(eq(attendanceRecords.schoolId, schoolId), gte(attendanceRecords.date, term.startsAt), lte(attendanceRecords.date, term.endsAt),
      by.classId ? eq(attendanceRecords.classId, by.classId) : undefined, by.studentIds ? inArray(attendanceRecords.studentId, by.studentIds) : undefined))
    .groupBy(attendanceRecords.studentId);
  return new Map(rows.map((r) => { const n = Number(r.n), x = Number(r.x);
    return [r.s, { days: n, absent: x, late: Number(r.l), inSchool: n - x, rate: pct(n - x, n) }]; }));
}

/** The marks themselves between two days: child → day → status. */
export async function marksBetween(schoolId: string, from: string, to: string, by: { classId?: string; studentIds?: string[] }) {
  if (by.studentIds && !by.studentIds.length) return new Map<string, Map<string, string>>();
  const rows = await db.select({ s: attendanceRecords.studentId, d: attendanceRecords.date, st: attendanceRecords.status }).from(attendanceRecords)
    .where(and(eq(attendanceRecords.schoolId, schoolId), gte(attendanceRecords.date, from), lte(attendanceRecords.date, to),
      by.classId ? eq(attendanceRecords.classId, by.classId) : undefined, by.studentIds ? inArray(attendanceRecords.studentId, by.studentIds) : undefined));
  const out = new Map<string, Map<string, string>>();
  for (const r of rows) (out.get(r.s) ?? out.set(r.s, new Map()).get(r.s)!).set(r.d, r.st);
  return out;
}

/** One letter for a day (see ui/marks.tsx). */
export function letter(d: string, status: string | undefined, term: Span, holidays: Map<string, string>, today: string) {
  if (d < term.startsAt || d > term.endsAt) return ".";
  if (d > today) return holidays.has(d) ? "H" : ".";
  if (status) return status === "absent" ? "A" : status === "late" ? "L" : "P"; // a mark that exists shows, even on a day off
  return holidays.has(d) ? "H" : "-";
}
