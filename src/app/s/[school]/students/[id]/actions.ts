"use server";
import { moveClass } from "@/core/placement";
import { schoolToday } from "@/core/clock";
import { and, eq, ne, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db";
import {
  students, studentFiles, studentItems, enrollments, academicYears,
  routeStudents, classes,
} from "@/db/schema";
import { requireSchool } from "@/core/school-context";
import { uid } from "@/lib/utils";
import { withFlash } from "@/lib/flash";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim() || null;

/** The office's side of a child: names, class, admission number. The rest of
 *  what is known about them is saved group by group (updateStudentDetails). */
export async function updateStudent(slug: string, id: string, f: FormData) {
  const { school } = await requireSchool(slug, ["admin"]);
  const fail: (m: string) => never = (m) => redirect(withFlash(`/students/${id}`, m, { error: true }));
  const admissionNo = str(f, "admissionNo"), firstName = str(f, "firstName"), lastName = str(f, "lastName");
  if (!firstName || !lastName) fail("First and last name are needed.");
  if (admissionNo) {
    const [dup] = await db.select({ f: students.firstName, l: students.lastName }).from(students).where(and(
      eq(students.schoolId, school.id), eq(students.admissionNo, admissionNo), ne(students.id, id)));
    if (dup) fail(`${admissionNo} already belongs to ${dup.f} ${dup.l}. Nothing was saved.`);
  }
  const classId = str(f, "classId");
  if (classId && !(await db.select({ id: classes.id }).from(classes).where(and(eq(classes.id, classId), eq(classes.schoolId, school.id)))).length) fail("Choose a class from the list.");
  await db.update(students).set({
    ...(admissionNo ? { admissionNo } : {}), firstName, lastName, otherNames: str(f, "otherNames"),
    sex: f.get("sex") === "female" ? "female" : "male", classId,
    boarding: f.get("attendance") === "boarder", admittedOn: str(f, "admittedOn"),
  }).where(and(eq(students.id, id), eq(students.schoolId, school.id)));
  if (classId) await moveClass(school.id, id, classId); // this year's enrolment follows; earlier years keep theirs
  revalidatePath(`/students/${id}`);
  redirect(withFlash(`/students/${id}`, "Saved."));
}

const DETAIL_KEYS = [
  "otherNames", "dob", "idNumber", "placeOfBirth", "nationality", "hometown", "religion",
  "address", "previousSchool", "bloodGroup", "medicalNotes", "emergencyName", "emergencyPhone",
] as const;

/** "Add more details" on the student's page: each folded group posts only its
 *  own fields, so only the fields present in the form are written. */
export async function updateStudentDetails(slug: string, id: string, f: FormData) {
  const { school } = await requireSchool(slug, ["admin"]);
  const set: Partial<typeof students.$inferInsert> = {};
  for (const k of DETAIL_KEYS) if (f.has(k)) set[k] = str(f, k);
  if (f.has("attendance")) set.boarding = f.get("attendance") === "boarder";
  await db.update(students).set(set).where(and(eq(students.id, id), eq(students.schoolId, school.id)));
  revalidatePath(`/students/${id}`);
  redirect(withFlash(`/students/${id}`, "Details saved."));
}

/** ENROL an existing student: place them into a year + class. One enrolment
 *  row per (student, year) — re-enrolling the same year updates the placement
 *  instead of duplicating the child (add ≠ enrol). */
export async function enrollStudent(slug: string, id: string, f: FormData) {
  const { school } = await requireSchool(slug, ["admin"]);
  const [s] = await db.select().from(students)
    .where(and(eq(students.id, id), eq(students.schoolId, school.id)));
  if (!s) return;
  const yearId = String(f.get("yearId") ?? ""), classId = String(f.get("classId") ?? "");
  if (!yearId || !classId) return;
  const [year] = await db.select().from(academicYears).where(and(
    eq(academicYears.id, yearId), eq(academicYears.schoolId, school.id)));
  if (!year) return;
  const status = String(f.get("enrollType") || "enrolled");
  await db.insert(enrollments)
    .values({ id: uid(), schoolId: school.id, studentId: id, yearId, classId, status })
    .onConflictDoUpdate({
      target: [enrollments.studentId, enrollments.yearId],
      set: { classId, status },
    });
  if (year.isCurrent) {
    const readmit = s.status === "left" || s.status === "alumni";
    await db.update(students).set({
      classId, boarding: f.get("boarding") === "on",
      // re-admission: same file, same history — status flips back and the
      // old exit record clears (it lives on in the closed enrolment rows)
      ...(readmit ? { status: "active", exitDate: null, exitReason: null,
        exitDestination: null, exitNote: null } : {}),
    }).where(eq(students.id, id));
  }
  revalidatePath(`/students/${id}`);
  redirect(withFlash(`/students/${id}?tab=academics`, `Placed for ${year.name}.`));
}

const EXIT_REASONS = ["transferred", "withdrawn", "completed", "expelled", "other"] as const;

/** OFFBOARDING — a status transition, never a delete. History (attendance,
 *  reports, ledger, documents) stays intact under the same student id.
 *  Side effects: current-year enrolment closed with the exit reason,
 *  transport assignment released, drops off every active roster (all of
 *  them filter status = "active"), and the student portal goes read-only. */
export async function exitStudent(slug: string, id: string, f: FormData) {
  const { school } = await requireSchool(slug, ["admin"]);
  const [s] = await db.select().from(students)
    .where(and(eq(students.id, id), eq(students.schoolId, school.id)));
  if (!s || s.status !== "active") redirect(`/students/${id}`);

  const reason = String(f.get("reason") ?? "");
  if (!(EXIT_REASONS as readonly string[]).includes(reason))
    redirect(withFlash(`/students/${id}`, "Choose why they are leaving.", { error: true }));

  // clearance gate: outstanding fees / custody items need an explicit
  // acknowledgement — and in "block" mode a fee balance stops the exit
  // outright until it's paid or formally waived
  const { studentBalance } = await import("@/modules/fees/engine");
  const { getFeesConfig } = await import("@/modules/fees/config");
  const gate = getFeesConfig(school.settings).clearanceGate;
  const [ledgerBal, custody] = await Promise.all([
    studentBalance(school.id, id),
    db.select({ id: studentItems.id }).from(studentItems).where(and(
      eq(studentItems.studentId, id), isNull(studentItems.returnedAt))),
  ]);
  const bal = gate === "off" ? 0 : ledgerBal;
  if (gate === "block" && bal > 0) redirect(withFlash(`/students/${id}`, "Fees are still owed, and this school does not let a child leave until they are cleared.", { error: true }));
  const hasIssues = bal > 0 || custody.length > 0;
  if (hasIssues && f.get("override") !== "on")
    redirect(withFlash(`/students/${id}`, "Something is still owed or not returned. Tick the box at the bottom to go ahead anyway.", { error: true }));

  const exitDate = String(f.get("exitDate") || "") || schoolToday(school);
  await db.update(students).set({
    status: reason === "completed" ? "alumni" : "left",
    exitDate, exitReason: reason,
    exitDestination: str(f, "exitDestination"), exitNote: str(f, "exitNote"),
  }).where(and(eq(students.id, id), eq(students.schoolId, school.id)));

  // close the current year's enrolment with the reason (history, not deletion)
  const [year] = await db.select().from(academicYears).where(and(
    eq(academicYears.schoolId, school.id), eq(academicYears.isCurrent, true)));
  if (year) await db.update(enrollments)
    .set({ status: reason === "completed" ? "graduated" : reason })
    .where(and(eq(enrollments.studentId, id), eq(enrollments.yearId, year.id)));

  // release operational resources (assignments, not history)
  await db.delete(routeStudents).where(and(
    eq(routeStudents.studentId, id), eq(routeStudents.schoolId, school.id)));

  revalidatePath("/students");
  revalidatePath(`/students/${id}`);
  redirect(withFlash(`/students/${id}`, `${s.firstName} ${s.lastName} has left the school. Undo from the file if this was recorded in error.`));
}

/** Undo an exit recorded in error (distinct from re-admission, which is the
 *  Enrol flow and creates a fresh enrolment). */
export async function cancelExit(slug: string, id: string) {
  const { school } = await requireSchool(slug, ["admin"]);
  const [s] = await db.select().from(students)
    .where(and(eq(students.id, id), eq(students.schoolId, school.id)));
  if (!s || (s.status !== "left" && s.status !== "alumni") || !s.exitReason) return;
  await db.update(students).set({
    status: "active", exitDate: null, exitReason: null,
    exitDestination: null, exitNote: null,
  }).where(eq(students.id, id));
  const [year] = await db.select().from(academicYears).where(and(
    eq(academicYears.schoolId, school.id), eq(academicYears.isCurrent, true)));
  if (year) await db.update(enrollments).set({ status: "enrolled" })
    .where(and(eq(enrollments.studentId, id), eq(enrollments.yearId, year.id)));
  revalidatePath("/students");
  revalidatePath(`/students/${id}`);
}

export async function savePaymentNote(slug: string, id: string, f: FormData) {
  const { school } = await requireSchool(slug, ["admin"]);
  await db.update(students).set({ paymentNote: str(f, "paymentNote") })
    .where(and(eq(students.id, id), eq(students.schoolId, school.id)));
  revalidatePath(`/students/${id}`);
  redirect(withFlash(`/students/${id}?tab=fees`, "Fee arrangement saved."));
}

export async function setStudentPhoto(slug: string, id: string, fileKey: string) {
  const { school } = await requireSchool(slug, ["admin"]);
  if (!fileKey.startsWith(`school/${school.id}/`)) return { error: "Invalid file" };
  await db.update(students).set({ photoUrl: fileKey })
    .where(and(eq(students.id, id), eq(students.schoolId, school.id)));
  revalidatePath(`/students/${id}`);
  return { ok: true };
}

/** Attach a digital document (already uploaded to R2 via /api/upload). */
export async function addStudentFile(slug: string, id: string, payload: {
  kind: string; title: string; fileKey: string; note?: string;
}) {
  const { school, user } = await requireSchool(slug, ["admin"]);
  if (!payload.fileKey.startsWith(`school/${school.id}/`)) return { error: "Invalid file" };
  await db.insert(studentFiles).values({
    id: uid(), schoolId: school.id, studentId: id,
    kind: payload.kind, title: payload.title.slice(0, 120),
    fileKey: payload.fileKey, note: payload.note?.slice(0, 300) || null,
    uploadedBy: user.name,
  });
  revalidatePath(`/students/${id}`);
  return { ok: true };
}

/** Record a physical item taken into custody (originals, cards, etc.). */
export async function addStudentItem(slug: string, id: string, f: FormData) {
  const { school, user } = await requireSchool(slug, ["admin"]);
  const itemName = str(f, "itemName"), location = str(f, "location");
  if (!itemName || !location) redirect(withFlash(`/students/${id}?tab=documents`, "Say what it is and where it is kept.", { error: true }));
  await db.insert(studentItems).values({
    id: uid(), schoolId: school.id, studentId: id,
    itemName, location, receivedFrom: str(f, "receivedFrom"),
    note: str(f, "note"), receivedBy: user.name,
  });
  revalidatePath(`/students/${id}`);
  redirect(withFlash(`/students/${id}?tab=documents`, `${itemName} recorded.`));
}

export async function returnStudentItem(slug: string, id: string, itemId: string, f: FormData) {
  const { school } = await requireSchool(slug, ["admin"]);
  await db.update(studentItems).set({
    returnedAt: new Date(), returnedTo: str(f, "returnedTo") ?? "guardian",
  }).where(and(eq(studentItems.id, itemId), eq(studentItems.schoolId, school.id)));
  revalidatePath(`/students/${id}`);
  redirect(withFlash(`/students/${id}?tab=documents`, "Marked as given back."));
}
