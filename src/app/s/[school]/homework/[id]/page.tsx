import { schoolToday } from "@/core/clock";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { assignments, classes, subjects, submissions, students } from "@/db/schema";
import { requireModule } from "@/core/school-context";
import { getStudentSelf } from "@/core/portal";
import { markSubmission } from "../../portal-actions";
import { recordSubmissionReceipt } from "../actions";
import { getHomeworkConfig } from "@/modules/homework/config";
import { Card, DataTable, PageHeader, Tr, Td } from "@/ui/kit";
import { SubmitHomework } from "./submit";
import { r2Enabled, presignDownload } from "@/lib/r2";
import { SubmitButton } from "@/ui/feedback";

export default async function HomeworkDetail({ params }: {
  params: Promise<{ school: string; id: string }>;
}) {
  const { school: slug, id } = await params;
  const { school, user } = await requireModule(slug, "homework");
  const cfg = getHomeworkConfig(school.settings);
  const [a] = await db.select({
    id: assignments.id, title: assignments.title, instructions: assignments.instructions,
    dueDate: assignments.dueDate, classId: assignments.classId,
    className: classes.name, subject: subjects.name,
  }).from(assignments)
    .leftJoin(classes, eq(assignments.classId, classes.id))
    .leftJoin(subjects, eq(assignments.subjectId, subjects.id))
    .where(and(eq(assignments.id, id), eq(assignments.schoolId, school.id)));
  if (!a) notFound();

  // ── student view: instructions + submit ──
  if (user.role === "student") {
    const me = await getStudentSelf(school.id, user.id);
    if (!me || me.classId !== a.classId) notFound();
    const [mine] = await db.select().from(submissions)
      .where(and(eq(submissions.assignmentId, id), eq(submissions.studentId, me.id)));
    return (
      <div className="max-w-lg">
        <PageHeader title={a.title} sub={`${a.subject} · due ${a.dueDate}`} />
        {a.instructions && <Card className="mb-4 text-sm">{a.instructions}</Card>}
        {cfg.recordMarks && mine?.mark != null && (
          <Card className="mb-4">
            <p className="text-sm">Mark: <b>{mine.mark}</b>{mine.feedback && ` — ${mine.feedback}`}</p>
          </Card>
        )}
        <SubmitHomework slug={slug} assignmentId={id} uploadsEnabled={r2Enabled}
          existingNote={mine?.note ?? ""} hasFile={!!mine?.fileUrl}
          submittedAt={mine?.submittedAt?.toISOString() ?? null} />
      </div>
    );
  }

  // ── parent view: THIS assignment for MY children only — never the roster ──
  if (user.role === "parent") {
    const { getParentChildren } = await import("@/core/portal");
    const kids = (await getParentChildren(school.id, user.id)).filter((k) => k.classId === a.classId);
    if (!kids.length) notFound();
    const kidSubs = await db.select().from(submissions).where(and(
      eq(submissions.assignmentId, id),
      eq(submissions.schoolId, school.id)));
    const byKid = new Map(kidSubs.map((s) => [s.studentId, s]));
    const today = schoolToday(school);
    return (
      <div className="max-w-lg">
        <PageHeader title={a.title} sub={`${a.className} · ${a.subject} · due ${a.dueDate}`} />
        {a.instructions && <Card className="mb-4 text-sm">{a.instructions}</Card>}
        <Card>
          <h2 className="font-semibold">Your child{kids.length > 1 ? "ren" : ""}</h2>
          <ul className="mt-2 divide-y divide-border text-sm">
            {kids.map((k) => {
              const s = byKid.get(k.id);
              return (
                <li key={k.id} className="flex items-center justify-between py-1.5">
                  <span>{k.firstName} {k.lastName}</span>
                  {!cfg.recordSubmissions ? (
                    <span className="text-[13px] text-muted-foreground">hand-ins not tracked in-app</span>
                  ) : s ? (
                    <span className="text-[13.5px] font-medium text-success">
                      Handed in ✓{cfg.recordMarks && s.mark != null ? ` · mark ${s.mark}` : ""}
                    </span>
                  ) : (
                    <span className={`text-[13.5px] ${a.dueDate < today ? "font-medium text-danger" : "text-muted-foreground"}`}>
                      {a.dueDate < today ? "not handed in" : "pending"}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
    );
  }

  // ── teacher/admin view: submissions + marking ──
  if (!["admin", "teacher", "platform_admin"].includes(user.role)) notFound();
  if (user.role === "teacher") {
    const { getTeacherScope } = await import("@/core/school-context");
    const scope = await getTeacherScope(school.id, user.id);
    if (!scope?.allClassIds.has(a.classId)) notFound(); // not one of their classes
  }
  const roster = await db.select({
    id: students.id, firstName: students.firstName, lastName: students.lastName,
  }).from(students).where(and(eq(students.schoolId, school.id),
    eq(students.classId, a.classId), eq(students.status, "active")))
    .orderBy(students.lastName);
  const subs = await db.select().from(submissions)
    .where(and(eq(submissions.assignmentId, id), eq(submissions.schoolId, school.id)));
  const byStudent = new Map(subs.map((s) => [s.studentId, s]));
  const fileLinks = new Map<string, string>();
  if (r2Enabled)
    for (const s of subs) if (s.fileUrl) fileLinks.set(s.studentId, await presignDownload(s.fileUrl));

  if (!cfg.recordSubmissions) {
    return (
      <div className="max-w-lg">
        <PageHeader title={a.title} sub={`${a.className} · ${a.subject} · due ${a.dueDate}`} />
        {a.instructions && <Card className="mb-4 text-sm">{a.instructions}</Card>}
        <p className="text-sm text-muted-foreground">
          This school keeps homework as reference only — hand-ins aren&apos;t tracked in the app.
          An admin can turn tracking on from the Homework page.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-3xl">
      <PageHeader title={a.title}
        sub={`${a.className} · ${a.subject} · due ${a.dueDate} · ${subs.length}/${roster.length} handed in`} />
      {a.instructions && <Card className="mb-4 text-sm">{a.instructions}</Card>}
      <DataTable head={cfg.recordMarks ? ["Student", "Status", "Work", "Mark & comment"] : ["Student", "Status", "Work", ""]}>
        {roster.map((r) => {
          const s = byStudent.get(r.id);
          return (
            <Tr key={r.id}>
              <Td className="font-medium">{r.lastName}, {r.firstName}</Td>
              <Td>{s
                ? <span className="font-medium text-success">Handed in {s.submittedAt.toISOString().slice(0, 10)}</span>
                : <span className="text-muted-foreground">Not yet</span>}</Td>
              <Td className="max-w-40 truncate text-xs">
                {s?.note}
                {fileLinks.has(r.id) && (
                  <a href={fileLinks.get(r.id)} className="ml-1 text-primary" target="_blank">Open work ↓</a>
                )}
              </Td>
              <Td>
                {cfg.recordMarks && s && (
                  <form action={markSubmission.bind(null, slug, id, r.id)} className="flex flex-wrap items-center gap-1">
                    <input name="mark" type="number" min={0} max={100} defaultValue={s.mark ?? ""} placeholder="Mark"
                      aria-label="Mark out of 100" className="w-16 rounded-md border border-border px-2 py-1 text-xs" />
                    <input name="feedback" defaultValue={s.feedback ?? ""} placeholder="Comment"
                      aria-label="Comment" className="w-32 rounded-md border border-border px-2 py-1 text-xs" />
                    <SubmitButton pendingText="Saving…"
                      className="rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground">
                      Save mark
                    </SubmitButton>
                    {s.mark != null && <span className="text-xs font-medium text-success">Marked ✓ · {s.mark}</span>}
                  </form>
                )}
                {!s && (
                  <form action={recordSubmissionReceipt.bind(null, slug, id, r.id)}>
                    <SubmitButton className="rounded-md border border-border px-2.5 py-1 text-[12px] font-medium hover:bg-muted"
                      pendingText="Saving…">Handed in</SubmitButton>
                  </form>
                )}
              </Td>
            </Tr>
          );
        })}
      </DataTable>
    </div>
  );
}
