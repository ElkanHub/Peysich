import { fmtDate } from "@/lib/day";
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
import { Sheet, SheetForm } from "@/ui/sheet";
import { Card, PageHeader, SectionHead, RowList, Field, btnGhostCls, inputCls } from "@/ui/kit";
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
        <PageHeader title={a.title} sub={`${a.subject} · due ${fmtDate(a.dueDate, { weekday: true })}`} />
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
        <PageHeader title={a.title} sub={`${a.className} · ${a.subject} · due ${fmtDate(a.dueDate, { weekday: true })}`} />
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
                    <span className="text-[13px] text-muted-foreground"></span>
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
        <PageHeader title={a.title} sub={`${a.className} · ${a.subject} · due ${fmtDate(a.dueDate, { weekday: true })}`} />
        {a.instructions && <Card className="mb-4 text-sm">{a.instructions}</Card>}
        <p className="text-sm text-muted-foreground">
          This school does not keep who handed in. The head can switch it on from the Homework page.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-3xl">
      <PageHeader title={a.title}
        sub={`${a.className} · ${a.subject} · due ${fmtDate(a.dueDate, { weekday: true })}. ${subs.length} of ${roster.length} handed in.`} />
      {a.instructions && <Card className="mb-4 text-sm">{a.instructions}</Card>}
      {([["Not yet", roster.filter((r) => !byStudent.has(r.id))], ["Handed in", roster.filter((r) => byStudent.has(r.id))]] as const).map(([title, kids]) => kids.length > 0 && (
        <section key={title} className="mb-5">
          <SectionHead title={title} sub={`${kids.length}`} className="mt-0" />
          <RowList>
            {kids.map((r) => {
              const s = byStudent.get(r.id);
              return (
                <div key={r.id} className="px-4 py-2.5">
                  <div className="flex min-h-10 items-center justify-between gap-3">
                    <span className="min-w-0"><span className="block truncate text-[15.5px] font-medium">{r.lastName}, {r.firstName}</span>
                      {s && <span className="block text-[13.5px] text-muted-foreground">{fmtDate(s.submittedAt, { weekday: true })}{cfg.recordMarks && s.mark != null ? ` · marked ${s.mark}` : ""}</span>}</span>
                    {!s ? (
                      <form action={recordSubmissionReceipt.bind(null, slug, id, r.id)}><SubmitButton className={btnGhostCls} pendingText="Saving…">Handed in</SubmitButton></form>
                    ) : cfg.recordMarks ? (
                      <Sheet id={`mark-${r.id}`} look="ghost" label={s.mark != null ? "Change mark" : "Mark it"} title={`${r.firstName} ${r.lastName}`} sub={a.title}>
                        {fileLinks.has(r.id) && <p><a href={fileLinks.get(r.id)} target="_blank" rel="noreferrer" className={btnGhostCls}>See the work</a></p>}
                        {s.note && <p className="whitespace-pre-wrap rounded-lg bg-muted/60 px-3.5 py-3 text-[15px]">{s.note}</p>}
                        <SheetForm action={markSubmission.bind(null, slug, id, r.id)} save="Save mark">
                          <Field label="Mark, out of 100"><input name="mark" type="number" min={0} max={100} defaultValue={s.mark ?? ""} className={inputCls + " !w-28"} /></Field>
                          <Field label="Comment" optional><textarea name="feedback" rows={3} defaultValue={s.feedback ?? ""} className={inputCls} /></Field>
                        </SheetForm>
                      </Sheet>
                    ) : fileLinks.has(r.id) ? <a href={fileLinks.get(r.id)} target="_blank" rel="noreferrer" className={btnGhostCls}>See the work</a> : null}
                  </div>
                  {s?.note && <p className="mt-1 text-[14.5px] text-muted-foreground">{s.note}</p>}
                </div>
              );
            })}
          </RowList>
        </section>
      ))}
    </div>
  );
}
