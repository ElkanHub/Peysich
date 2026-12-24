import { and, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { classes, guardians, staff, students } from "@/db/schema";
import { getTeacherScope, requireSchool } from "@/core/school-context";

export type Found = { kind: "Child" | "Parent" | "Staff"; label: string; sub: string; href: string };

/** Every word typed must be in the name, in any order: "mensah ama" finds Ama Mensah. */
const words = (q: string, ...cols: AnyPgColumn[]): SQL | undefined =>
  and(...q.split(" ").map((w) => or(...cols.map((c) => sql`${c} ilike ${"%" + w.replace(/[\\%_]/g, "\\$&") + "%"}`))));

/** The people half of the search box (ui/finder.tsx). The pages half needs no
 *  server. A person only ever finds whom their own menu would let them open. */
export async function GET(req: Request, { params }: { params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const { school, user, grants } = await requireSchool(slug);
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  if (q.length < 2 || !["admin", "teacher", "platform_admin"].includes(user.role)) return Response.json([]);
  const may = (tab: string) => user.role !== "teacher" && (!grants || grants.tabs.has(tab));

  let mine: string[] | null = null;
  if (user.role === "teacher") {
    const scope = await getTeacherScope(school.id, user.id);
    mine = scope ? [...scope.allClassIds] : [];
    if (!mine.length) return Response.json([]);
  }
  // a cashier has Fees but not Students: the child opens at the till instead
  const kidHref: ((id: string, name: string) => string) | null = mine || may("students") ? (id: string) => `/students/${id}` : may("fees") ? (_id: string, name: string) => `/fees?q=${encodeURIComponent(name)}` : null;
  const phone = q.replace(/\D/g, "");

  const [kids, parents, people] = await Promise.all([
    kidHref ? db.select({ id: students.id, first: students.firstName, last: students.lastName, no: students.admissionNo, status: students.status, cls: classes.name })
      .from(students).leftJoin(classes, eq(students.classId, classes.id))
      .where(and(eq(students.schoolId, school.id), mine ? and(eq(students.status, "active"), inArray(students.classId, mine)) : undefined,
        words(q, students.firstName, students.lastName, students.admissionNo)))
      .orderBy(sql`${students.status} <> 'active'`, students.firstName, students.lastName).limit(8) : [],
    may("guardians") ? db.select({ id: guardians.id, name: guardians.name, phone: guardians.phone }).from(guardians)
      .where(and(eq(guardians.schoolId, school.id), or(words(q, guardians.name), phone.length > 3 ? sql`${guardians.phone} like ${"%" + phone + "%"}` : undefined)))
      .orderBy(guardians.name).limit(5) : [],
    may("staff") ? db.select({ id: staff.id, name: staff.name, designation: staff.designation }).from(staff)
      .where(and(eq(staff.schoolId, school.id), words(q, staff.name))).orderBy(staff.name).limit(5) : [],
  ]);
  const found: Found[] = [
    ...kids.map((k) => ({ kind: "Child" as const, label: `${k.first} ${k.last}`, sub: k.status === "active" ? `${k.cls ?? "No class"}${k.no ? ` · ${k.no}` : ""}` : "Left the school", href: kidHref!(k.id, `${k.first} ${k.last}`) })),
    ...parents.map((p) => ({ kind: "Parent" as const, label: p.name, sub: `Parent${p.phone ? ` · ${p.phone}` : ""}`, href: `/guardians/${p.id}` })),
    ...people.map((s) => ({ kind: "Staff" as const, label: s.name, sub: s.designation || "Staff", href: `/staff/${s.id}` })),
  ];
  return Response.json(found, { headers: { "cache-control": "private, no-store" } });
}
