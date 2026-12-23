import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { academicYears, enrollments, students } from "@/db/schema";
import { listTerms } from "./terms";
import { yearEnd } from "./year";

/** Where the school stands at the end of its year (core/year.ts decides).
 *  The children have "moved into" a year once most of them are enrolled in it;
 *  one early admission for next year is not a promotion. */
export async function yearEndOf(schoolId: string) {
  const [terms, years, placed, [active]] = await Promise.all([
    listTerms(schoolId),
    db.select().from(academicYears).where(eq(academicYears.schoolId, schoolId)),
    db.select({ y: enrollments.yearId, n: sql<number>`count(*)` })
      .from(enrollments).innerJoin(students, and(eq(students.id, enrollments.studentId), eq(students.status, "active")))
      .where(eq(enrollments.schoolId, schoolId)).groupBy(enrollments.yearId),
    db.select({ n: sql<number>`count(*)` }).from(students).where(and(eq(students.schoolId, schoolId), eq(students.status, "active"))),
  ]);
  const half = Number(active.n) / 2;
  return yearEnd(terms, years, new Set(placed.filter((p) => Number(p.n) > half).map((p) => p.y)));
}
