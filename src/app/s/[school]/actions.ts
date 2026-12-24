"use server";
import { schoolToday } from "@/core/clock";
import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { withFlash } from "@/lib/flash";
import { z } from "zod";
import { db } from "@/db";
import {
  academicYears, terms, levels, classes, subjects, staff, students,
  guardians, studentGuardians, enrollments, schools,
} from "@/db/schema";
import { requireSchool } from "@/core/school-context";
import { uid } from "@/lib/utils";

/* All actions are scoped: requireSchool(slug, roles) first, school.id injected
   into every query. slug comes from the page (bound), never from user input. */

// ── Academic setup ──
export async function createYear(slug: string, f: FormData) {
  const { school } = await requireSchool(slug, ["admin"]);
  const { splitYear } = await import("@/core/term-phase");
  const { datesProblem } = await import("@/core/year");
  const { listTerms } = await import("@/core/terms");
  const name = String(f.get("name") ?? "").trim(), startsAt = String(f.get("startsAt") ?? ""), endsAt = String(f.get("endsAt") ?? "");
  const all = await listTerms(school.id);
  const whole = datesProblem([{ name, startsAt, endsAt }], all.map((t) => ({ name: `${t.name} ${t.year.name}`, startsAt: t.startsAt, endsAt: t.endsAt })));
  if (whole) redirect(withFlash("/settings?s=calendar", whole, { error: true }));
  if (all.some((t) => t.year.name === name)) redirect(withFlash("/settings?s=calendar", `${name} already exists.`, { error: true }));
  const yearId = uid();
  // the running year stays the current one until its last term is closed:
  // new admissions go into the year the school is in, not the one being planned
  const running = all.some((t) => t.state === "open" || t.state === "ended" || (t.state === "upcoming" && t.year.isCurrent));
  const today = schoolToday(school);
  // three terms with a holiday between them, editable; the one whose dates
  // contain today opens at once, the rest wait their turn
  const rows = splitYear(startsAt, endsAt).map((x) => ({ id: uid(), schoolId: school.id, yearId, ...x }));
  const live = running ? undefined : rows.find((r) => r.startsAt <= today && today <= r.endsAt);
  // a school that joins in December has no Term 1 here: put away what was over
  // before the first term still to come, so Home counts down to the right one
  const over = all.length ? [] : rows.filter((r) => r.endsAt < today);
  const past = new Set(over.length < rows.length ? over : []);
  const first = rows.find((r) => !past.has(r)) ?? rows[0];
  await db.transaction(async (tx) => {
    if (!running) await tx.update(academicYears).set({ isCurrent: false }).where(eq(academicYears.schoolId, school.id));
    await tx.insert(academicYears).values({ id: yearId, schoolId: school.id, name, startsAt, endsAt, isCurrent: !running });
    await tx.insert(terms).values(rows.map((r) => ({ ...r, isCurrent: !running && r === (live ?? first), openedAt: r === live ? new Date() : null,
      ...(past.has(r) ? { closedAt: new Date(), closedBy: "Before SchoolSpec", scoresLocked: true } : {}) })));
  });
  revalidatePath("/", "layout");
  // the first year is a step of setting up: Home has the next one
  redirect(withFlash(all.length ? "/settings?s=calendar" : "/", `${name} is ready, with three terms. You can change any date under Term dates.`));
}

import { LEVEL_TEMPLATE } from "@/lib/levels";

/** Seed ticked levels + one class each + GES-typical subjects (edit > create). */
export async function setupLevels(slug: string, f: FormData) {
  const { school } = await requireSchool(slug, ["admin"]);
  const picked = LEVEL_TEMPLATE.filter(([code]) => f.get(`lv_${code}`));
  for (let i = 0; i < picked.length; i++) {
    const [code, name, preschool] = picked[i];
    const levelId = uid();
    await db.insert(levels).values({ id: levelId, schoolId: school.id, code, name, sortOrder: i, preschool })
      .onConflictDoNothing();
    const [lv] = await db.select().from(levels)
      .where(and(eq(levels.schoolId, school.id), eq(levels.code, code)));
    const existing = await db.select({ id: classes.id }).from(classes)
      .where(and(eq(classes.schoolId, school.id), eq(classes.levelId, lv.id)));
    if (!existing.length)
      await db.insert(classes).values({ id: uid(), schoolId: school.id, levelId: lv.id, name: `${name} A` });
  }
  const GES = ["English Language", "Mathematics", "Science", "Our World Our People",
    "Religious & Moral Education", "Creative Arts", "Ghanaian Language", "Computing",
    "Career Technology", "Social Studies", "French"];
  await db.insert(subjects).values(GES.map((name) => ({ id: uid(), schoolId: school.id, name })))
    .onConflictDoNothing();
  revalidatePath("/", "layout");
  redirect(withFlash("/", `${picked.length} class${picked.length === 1 ? "" : "es"} made, with their subjects.`));
}

export async function addClass(slug: string, f: FormData) {
  const { school } = await requireSchool(slug, ["admin"]);
  await db.insert(classes).values({
    id: uid(), schoolId: school.id, levelId: String(f.get("levelId")), name: String(f.get("name")).trim(),
  });
  revalidatePath(`/settings`);
  redirect(withFlash("/settings?s=classes", `${String(f.get("name")).trim()} added.`));
}

export async function saveBranding(slug: string, f: FormData) {
  const { school } = await requireSchool(slug, ["admin"]);
  await db.update(schools).set({
    branding: {
      ...school.branding,
      motto: String(f.get("motto") ?? ""), address: String(f.get("address") ?? ""),
      phone: String(f.get("phone") ?? ""), email: String(f.get("email") ?? ""),
      primaryColor: String(f.get("primaryColor") ?? ""),
    },
    ownerPhone: String(f.get("ownerPhone") ?? "").trim() || null,
    updatedAt: new Date(),
  }).where(eq(schools.id, school.id));
  // the school object is cached per-tenant — without this, the new colour
  // saves but every page (and every paper) keeps serving the old branding
  const { invalidateSchool } = await import("@/core/tenant");
  invalidateSchool(slug);
  revalidatePath(`/settings`);
  redirect(withFlash("/settings?s=identity", "Saved. New papers carry it from now on."));
}

// ── People ──
const studentSchema = z.object({
  firstName: z.string().min(1), lastName: z.string().min(1),
  sex: z.enum(["male", "female"]), classId: z.string().min(1),
  admissionNo: z.string().optional(), dob: z.string().optional(),
  guardianName: z.string().optional(), guardianPhone: z.string().optional(),
});

export async function createStudent(slug: string, _: unknown, f: FormData) {
  const { school } = await requireSchool(slug, ["admin"]);
  const p = studentSchema.safeParse(Object.fromEntries(f));
  if (!p.success) return { error: p.error.issues[0].message };
  const d = p.data;
  const [{ n }] = await db.select({ n: sql<number>`count(*)` }).from(students)
    .where(eq(students.schoolId, school.id));
  const [{ act }] = await db.select({ act: sql<number>`count(*)` }).from(students)
    .where(and(eq(students.schoolId, school.id), eq(students.status, "active")));
  if (Number(act) >= school.studentCap)
    return { error: `Student limit reached (${school.studentCap} on your plan) — upgrade in Billing to add more` };
  const id = uid();
  await db.insert(students).values({
    id, schoolId: school.id,
    admissionNo: d.admissionNo || `ADM${String(Number(n) + 1).padStart(4, "0")}`,
    firstName: d.firstName, lastName: d.lastName, sex: d.sex,
    dob: d.dob || null, classId: d.classId,
  });
  const [year] = await db.select().from(academicYears)
    .where(and(eq(academicYears.schoolId, school.id), eq(academicYears.isCurrent, true)));
  if (year) await db.insert(enrollments).values({
    id: uid(), schoolId: school.id, studentId: id, yearId: year.id, classId: d.classId,
  }).onConflictDoNothing();
  if (d.guardianName && d.guardianPhone) {
    let [g] = await db.select().from(guardians)
      .where(and(eq(guardians.schoolId, school.id), eq(guardians.phone, d.guardianPhone)));
    if (!g) {
      const gid = uid();
      await db.insert(guardians).values({ id: gid, schoolId: school.id, name: d.guardianName, phone: d.guardianPhone });
      [g] = await db.select().from(guardians).where(eq(guardians.id, gid));
    }
    await db.insert(studentGuardians).values({ studentId: id, guardianId: g.id }).onConflictDoNothing();
  }
  revalidatePath(`/students`);
  return { ok: true };
}

export async function createStaff(slug: string, f: FormData) {
  const { school } = await requireSchool(slug, ["admin"]);
  await db.insert(staff).values({
    id: uid(), schoolId: school.id, name: String(f.get("name")),
    email: String(f.get("email") || "") || null, phone: String(f.get("phone") || "") || null,
    staffRole: String(f.get("staffRole") || "teacher"),
  });
  revalidatePath(`/staff`);
}

/** CSV import: firstName,lastName,sex,className,guardianName,guardianPhone
 *  Per-row errors reported; valid rows imported (doc 10). */
export async function importStudents(slug: string, _: unknown, f: FormData) {
  const { school } = await requireSchool(slug, ["admin"]);
  const text = String(f.get("csv") ?? "").trim();
  if (!text) return { error: "Paste CSV rows first" };
  const cls = await db.select().from(classes).where(eq(classes.schoolId, school.id));
  const byName = new Map(cls.map((c) => [c.name.toLowerCase(), c.id]));
  const errors: string[] = []; let ok = 0;
  const rows = text.split(/\r?\n/).filter(Boolean);
  const start = /first/i.test(rows[0]) ? 1 : 0; // skip header row
  for (let i = start; i < rows.length; i++) {
    const [firstName, lastName, sex, className, guardianName, guardianPhone] =
      rows[i].split(",").map((s) => s?.trim());
    const classId = byName.get((className ?? "").toLowerCase());
    if (!firstName || !lastName) { errors.push(`Row ${i + 1}: missing name`); continue; }
    if (!["male", "female"].includes((sex ?? "").toLowerCase())) { errors.push(`Row ${i + 1}: sex must be male/female`); continue; }
    if (!classId) { errors.push(`Row ${i + 1}: unknown class "${className}"`); continue; }
    const fd = new FormData();
    fd.set("firstName", firstName); fd.set("lastName", lastName);
    fd.set("sex", sex.toLowerCase()); fd.set("classId", classId);
    if (guardianName) fd.set("guardianName", guardianName);
    if (guardianPhone) fd.set("guardianPhone", guardianPhone);
    const r = await createStudent(slug, null, fd);
    if (r && "error" in r) errors.push(`Row ${i + 1}: ${r.error}`); else ok++;
  }
  revalidatePath(`/students`);
  return { ok: true, imported: ok, errors };
}
