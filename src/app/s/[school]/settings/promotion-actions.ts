"use server";
import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { academicYears, classes, enrollments, platformAuditLogs, routeStudents, students, terms } from "@/db/schema";
import { requireSchool } from "@/core/school-context";
import { yearEndOf } from "@/core/year-end";
import { datesProblem, nextYearName } from "@/core/year";
import { listTerms } from "@/core/terms";
import { uid } from "@/lib/utils";
import { withFlash } from "@/lib/flash";

/** Year-end promotion, the way it happens on the ground: every class gets a
 *  destination, and individual students can be held back to repeat. All of it
 *  happens or none of it does, and it can only happen once a year. */
export async function runPromotion(slug: string, f: FormData) {
  const { school, user } = await requireSchool(slug, ["admin"]);
  const end = await yearEndOf(school.id);
  if (!end.ok) return redirect(withFlash(end.go === "settings" ? "/settings?s=calendar" : "/", end.why, { error: true }));
  const all = await listTerms(school.id);
  const lastDay = all.filter((t) => t.yearId === end.year.id).map((t) => t.endsAt).sort().at(-1)!;

  // next year: the one already set by hand, or the dates given here
  const spans = [1, 2, 3].map((n) => ({ name: `Term ${n}`, startsAt: String(f.get(`t${n}s`) ?? ""), endsAt: String(f.get(`t${n}e`) ?? "") }));
  if (!end.next) {
    const bad = datesProblem(spans, all.map((t) => ({ name: `${t.name} ${t.year.name}`, startsAt: t.startsAt, endsAt: t.endsAt })))
      || (spans[0].startsAt <= lastDay ? `Next year's Term 1 must start after ${lastDay}.` : "");
    if (bad) redirect(withFlash("/settings/promotion", bad, { error: true }));
  }
  const nextName = end.next?.name ?? (String(f.get("yearName") ?? "").trim() || nextYearName(end.year.name, end.year.startsAt));

  const [cls, roster] = await Promise.all([
    db.select({ id: classes.id }).from(classes).where(eq(classes.schoolId, school.id)),
    db.select({ id: students.id, classId: students.classId }).from(students)
      .where(and(eq(students.schoolId, school.id), eq(students.status, "active"))),
  ]);
  // a child the office already placed in next year keeps that place
  const early = new Map(end.next ? (await db.select({ s: enrollments.studentId, c: enrollments.classId }).from(enrollments)
    .where(eq(enrollments.yearId, end.next.id))).map((e) => [e.s, e.c]) : []);
  const known = new Set(cls.map((c) => c.id));
  // destination per class: a class id, "graduate", or "stay"
  const target = (classId: string) => {
    const v = String(f.get(`target_${classId}`) || "stay");
    return v === "graduate" || known.has(v) ? v : "stay";
  };
  const repeats = new Set([...f.keys()].filter((k) => k.startsWith("repeat_")).map((k) => k.slice(7)));

  const leavers: string[] = [], movers = new Map<string, string[]>();
  const placed: (typeof enrollments.$inferInsert)[] = [];
  const yearId = end.next?.id ?? uid();
  for (const s of roster) {
    if (!s.classId) continue;
    const dest = early.get(s.id) ?? (repeats.has(s.id) ? "stay" : target(s.classId));
    if (dest === "graduate") { leavers.push(s.id); continue; }
    const to = dest === "stay" ? s.classId : dest;
    if (to !== s.classId) movers.set(to, [...movers.get(to) ?? [], s.id]);
    placed.push({ id: uid(), schoolId: school.id, studentId: s.id, yearId, classId: to,
      status: repeats.has(s.id) ? "repeated" : to === s.classId ? "enrolled" : "promoted" });
  }
  const moved = [...movers.values()].reduce((a, x) => a + x.length, 0);

  await db.transaction(async (tx) => {
    await tx.update(academicYears).set({ isCurrent: false }).where(eq(academicYears.schoolId, school.id));
    await tx.update(academicYears).set({ closedAt: new Date() }).where(eq(academicYears.id, end.year.id));
    if (end.next) await tx.update(academicYears).set({ isCurrent: true }).where(eq(academicYears.id, yearId));
    else {
      await tx.insert(academicYears).values({ id: yearId, schoolId: school.id, name: nextName,
        startsAt: spans[0].startsAt, endsAt: spans[2].endsAt, isCurrent: true });
      // the three terms wait as upcoming; the sweep opens Term 1 on its first day
      await tx.insert(terms).values(spans.map((t) => ({ id: uid(), schoolId: school.id, yearId, ...t, isCurrent: false })));
    }
    // the children: who leaves, who moves, and where everyone sits next year
    for (let i = 0; i < leavers.length; i += 500) {
      const ids = leavers.slice(i, i + 500);
      await tx.update(students).set({ status: "alumni", exitDate: lastDay, exitReason: "completed" }).where(inArray(students.id, ids));
      await tx.update(enrollments).set({ status: "graduated" }).where(and(eq(enrollments.yearId, end.year.id), inArray(enrollments.studentId, ids)));
      await tx.delete(routeStudents).where(and(eq(routeStudents.schoolId, school.id), inArray(routeStudents.studentId, ids)));
    }
    // by child id, worked out above, so a class that just received children never moves them again
    for (const [to, ids] of movers) for (let i = 0; i < ids.length; i += 500)
      await tx.update(students).set({ classId: to }).where(inArray(students.id, ids.slice(i, i + 500)));
    for (let i = 0; i < placed.length; i += 500) await tx.insert(enrollments).values(placed.slice(i, i + 500))
      .onConflictDoNothing({ target: [enrollments.studentId, enrollments.yearId] });
    await tx.insert(platformAuditLogs).values({ id: uid(), actorUserId: user.id, action: "year.close", schoolId: school.id,
      detail: { year: end.year.name, nextYear: nextName, moved, left: leavers.length, by: user.name } });
  });

  revalidatePath("/", "layout");
  redirect(withFlash("/archives",
    `${end.year.name} is closed and in Archives. ${moved} children moved up; ${leavers.length} became past students. ${nextName} opens on its first day.`));
}
