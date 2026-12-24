import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { classes, students } from "@/db/schema";

/** The children a form can name, as "Ama Mensah, Basic 2 A (ADM0004)". */
export async function childNames(schoolId: string) {
  const rows = await db.select({ f: students.firstName, l: students.lastName, no: students.admissionNo, c: classes.name })
    .from(students).leftJoin(classes, eq(classes.id, students.classId))
    .where(and(eq(students.schoolId, schoolId), eq(students.status, "active"))).orderBy(students.firstName, students.lastName);
  return rows.map((r) => `${r.f} ${r.l}${r.c ? `, ${r.c}` : ""} (${r.no})`);
}

/** Who was typed: a name picked from the list, an admission number, or a name
 *  only one child has. Anything else comes back as a sentence to show. */
export async function findChild(schoolId: string, typed: unknown): Promise<{ id: string; name: string } | { error: string }> {
  const text = String(typed ?? "").trim();
  if (!text) return { error: "Type the child's name." };
  const no = (text.match(/\(([^()]+)\)\s*$/)?.[1] ?? text).toUpperCase();
  const rows = await db.select({ id: students.id, f: students.firstName, l: students.lastName, no: students.admissionNo })
    .from(students).where(and(eq(students.schoolId, schoolId), eq(students.status, "active")));
  const byNo = rows.find((r) => r.no.toUpperCase() === no);
  const want = text.toLowerCase().replace(/\s+/g, " ");
  const hits = byNo ? [byNo] : rows.filter((r) => [`${r.f} ${r.l}`, `${r.l} ${r.f}`, `${r.l}, ${r.f}`].some((n) => n.toLowerCase() === want));
  if (hits.length === 1) return { id: hits[0].id, name: `${hits[0].f} ${hits[0].l}` };
  return { error: hits.length ? `More than one child is called ${text}. Pick the right one from the list.` : `No child called ${text}. Pick the name from the list as you type.` };
}
