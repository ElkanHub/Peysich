import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { applicants, applicantGuardians, levels, classes, students, guardians } from "@/db/schema";
import { requireModule } from "@/core/school-context";
import { getIntakeConfig, parseDocs, STAGES, STAGE_LABEL } from "@/modules/admissions/config";
import { Sheet, SheetForm } from "@/ui/sheet";
import { addApplicant } from "./actions";
import { relationOptions } from "../students/student-form";
import { Empty, Field, PageHeader, Row, RowList, Stat, StatStrip, btnCls, inputCls } from "@/ui/kit";
import { fmtDate } from "@/lib/day";

/** The admissions desk — a pipeline, not a table. Every applicant sits in
 *  exactly one stage; days-in-stage keeps anyone from being forgotten. */
export default async function Admissions({ params, searchParams }: {
  params: Promise<{ school: string }>;
  searchParams: Promise<{ lvl?: string; q?: string }>;
}) {
  const { school: slug } = await params;
  const sp = await searchParams;
  const { school } = await requireModule(slug, "admissions", ["admin"]);
  const cfg = getIntakeConfig(school.settings);

  const [rows, lvs, cls, roster, allGuardians, apgRows] = await Promise.all([
    db.select().from(applicants).where(eq(applicants.schoolId, school.id)),
    db.select().from(levels).where(eq(levels.schoolId, school.id)).orderBy(levels.sortOrder),
    db.select().from(classes).where(eq(classes.schoolId, school.id)),
    db.select({ id: students.id, classId: students.classId }).from(students)
      .where(and(eq(students.schoolId, school.id), eq(students.status, "active"))),
    db.select({ phone: guardians.phone }).from(guardians).where(eq(guardians.schoolId, school.id)),
    db.select({ applicantId: applicantGuardians.applicantId, phone: applicantGuardians.phone })
      .from(applicantGuardians).where(eq(applicantGuardians.schoolId, school.id)),
  ]);
  const levelName = new Map(lvs.map((l) => [l.id, l.name]));
  const classLevel = new Map(cls.map((c) => [c.id, c.levelId]));
  const knownPhones = new Set(allGuardians.map((g) => g.phone).filter(Boolean));
  const apgPhones = new Map<string, string[]>();
  for (const r of apgRows) {
    if (!apgPhones.has(r.applicantId)) apgPhones.set(r.applicantId, []);
    apgPhones.get(r.applicantId)!.push(r.phone);
  }
  const hasSibling = (a: { id: string; guardianPhone: string }) =>
    [a.guardianPhone, ...(apgPhones.get(a.id) ?? [])].some((ph) => ph && knownPhones.has(ph));
  const enrolledByLevel = new Map<string, number>();
  for (const s of roster) {
    const lid = s.classId ? classLevel.get(s.classId) : null;
    if (lid) enrolledByLevel.set(lid, (enrolledByLevel.get(lid) ?? 0) + 1);
  }
  const seatsLeft = lvs.reduce((acc, l) => {
    const cap = cfg.seats[l.id];
    return cap ? acc + Math.max(0, cap - (enrolledByLevel.get(l.id) ?? 0)) : acc;
  }, 0);
  const hasSeats = Object.keys(cfg.seats).length > 0;

  const q = (sp.q ?? "").toLowerCase();
  const shown = rows
    .filter((a) => !sp.lvl || a.levelId === sp.lvl)
    .filter((a) => !q || a.name.toLowerCase().includes(q) || a.guardianPhone.includes(q))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const byStage = (s: string) => shown.filter((a) => a.status === s);
  const inPipeline = rows.filter((a) => !["waitlist", "rejected"].includes(a.status));
  const admitted = rows.filter((a) => a.status === "admitted").length;
  const conversion = inPipeline.length ? Math.round((admitted / inPipeline.length) * 100) : 0;
  const days = (d: Date) => Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000));
  const docsMissing = (a: typeof rows[number]) => {
    const got = parseDocs(a.docs);
    return cfg.docs.some((d) => !got[d.key]);
  };

  return (
    <div className="max-w-5xl">
      <PageHeader title="Admissions" action={
        <Sheet id="new" label="New application" title="New application" sub="Name, level and a phone number are enough for now.">
          <SheetForm action={addApplicant.bind(null, slug)} save="Save application">
            <Field label="Child's full name"><input name="name" required className={inputCls} /></Field>
            <Field label="Level they want"><select name="levelId" className={inputCls}>{lvs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
            <Field label="Parent's name" optional><input name="guardianName" className={inputCls} /></Field>
            <Field label="Parent's phone"><input name="guardianPhone" type="tel" required className={inputCls} /></Field>
            <Field label="Who" optional><select name="relation" className={inputCls}>{relationOptions}</select></Field>
            <Field label="Parent's email" optional><input name="guardianEmail" type="email" className={inputCls} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Date of birth" optional><input name="dob" type="date" className={inputCls} /></Field>
              <Field label="Boy or girl" optional><select name="sex" className={inputCls}><option value="">Not said</option><option value="female">Girl</option><option value="male">Boy</option></select></Field>
            </div>
            <Field label="School they attend now" optional><input name="prevSchool" className={inputCls} /></Field>
            <Field label="How did they hear of you?" optional><input name="source" placeholder="Church member" className={inputCls} /></Field>
          </SheetForm>
        </Sheet>
      }
        sub={cfg.open ? `Children asking to join${cfg.closesOn ? `. Closes ${fmtDate(cfg.closesOn)}` : ""}.` : "Applications are closed. Open them under Seats and documents."} />

      {rows.length > 0 && (
        <StatStrip cols={3}>
          <Stat label="Waiting" value={String(inPipeline.length)} hint={`${byStage("new").length} new`} />
          <Stat label="Admitted" value={String(admitted)} hint={`${conversion}% of all`} />
          <Stat label="Seats left" value={hasSeats ? String(seatsLeft) : "—"} hint={hasSeats ? undefined : "not set"} />
        </StatStrip>
      )}

      {rows.length > 0 && <div className="chip-row mb-4 flex flex-wrap items-center gap-1.5">
        <Link href="/admissions" className={`inline-flex min-h-9 items-center rounded-full px-3 text-[14px] font-medium ${!sp.lvl
          ? "bg-brand-container text-on-brand-container" : "border border-border hover:bg-muted"}`}>
          All levels
        </Link>
        {lvs.filter((l) => rows.some((a) => a.levelId === l.id)).map((l) => (
          <Link key={l.id} href={`/admissions?lvl=${l.id}`}
            className={`inline-flex min-h-9 items-center rounded-full px-3 text-[14px] font-medium ${sp.lvl === l.id
              ? "bg-brand-container text-on-brand-container" : "border border-border hover:bg-muted"}`}>
            {l.name}
          </Link>
        ))}
        <form className="ml-auto max-md:hidden" action="/admissions">
          <input name="q" defaultValue={sp.q ?? ""} placeholder="Search name or phone…"
            className="rounded-full border border-border bg-card px-3.5 py-1.5 text-[13px] outline-none focus:border-primary" />
        </form>
      </div>}
      {rows.length > 0 && <form className="mb-4 md:hidden" action="/admissions">
        <input name="q" defaultValue={sp.q ?? ""} placeholder="Search name or phone…"
          className="h-10 w-full rounded-md border border-border bg-card px-3.5 text-[15px] outline-none focus:border-primary" />
      </form>}

      {rows.length === 0 ? (
        <Empty art="empty-students" title="No applications yet"
          hint="When a parent asks for a place, write down the child's name, the class and a phone number. You follow it here until they join." action={<Link href="/admissions?open=new" className={btnCls}>New application</Link>} />
      ) : (
        /* the pipeline: four stages left to right. Below lg it is one row that
           scrolls sideways — each column most of the screen wide, snapping —
           so the stages keep their order and more cards only make a column
           taller, never the page wider. */
        <div className="space-y-3 lg:grid lg:grid-cols-4 lg:gap-3 lg:space-y-0">
          {STAGES.map((stage) => {
            const list = byStage(stage);
            return (
              <div key={stage} className={`rounded-lg bg-muted/60 p-2.5${list.length ? "" : " max-lg:hidden"}`}>
                <p className="mb-2 flex items-center justify-between px-1 text-[14px] font-semibold">
                  {STAGE_LABEL[stage]}
                  <span className="rounded-full border border-border bg-card px-2 text-[11px]" data-nums="">{list.length}</span>
                </p>
                <div className="space-y-2">
                  {list.slice(0, 8).map((a) => (
                    <Link key={a.id} href={`/admissions/${a.id}`}
                      className="block rounded-md border border-border bg-card p-2.5 shadow-[var(--shadow-sm)] transition-colors hover:border-primary/50">
                      <p className="text-[15px] font-semibold leading-tight">{a.name}</p>
                      <p className="text-[13.5px] text-muted-foreground" data-nums="">
                        {levelName.get(a.levelId) ?? "—"} · {a.guardianPhone}
                      </p>
                      <p className="mt-1.5 flex flex-wrap gap-1">
                        {stage === "admitted" && a.admittedStudentId ? (
                          <span className="rounded-full bg-success/10 px-2 py-0.5 text-[12.5px] font-semibold text-success">student file →</span>
                        ) : (
                          <span className="rounded-full bg-muted px-2 py-0.5 text-[12.5px] font-medium text-muted-foreground" data-nums="">
                            {days(a.stageAt) === 0 ? "today" : `${days(a.stageAt)} days waiting`}
                          </span>
                        )}
                        {stage !== "admitted" && docsMissing(a) && (
                          <span className="rounded-full bg-danger/10 px-2 py-0.5 text-[12.5px] font-semibold text-danger">papers missing</span>
                        )}
                        {stage !== "admitted" && hasSibling(a) && (
                          <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[12.5px] font-semibold text-primary">sibling here</span>
                        )}
                        {stage === "offer" && a.offerDeadline && (
                          <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[12.5px] font-semibold text-warning" data-nums="">
                            reply by {fmtDate(a.offerDeadline)}
                          </span>
                        )}
                        {stage === "screening" && a.interviewAt && (
                          <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[12.5px] font-semibold text-warning" data-nums="">
                            interview {fmtDate(a.interviewAt)}
                          </span>
                        )}
                        {stage === "screening" && a.testScore !== null && (
                          <span className="rounded-full bg-success/10 px-2 py-0.5 text-[12.5px] font-semibold text-success" data-nums="">
                            test {a.testScore}/{cfg.testMax}
                          </span>
                        )}
                      </p>
                    </Link>
                  ))}
                  {list.length > 8 && (
                    <p className="px-1 text-[12px] text-muted-foreground" data-nums="">+ {list.length - 8} more…</p>
                  )}
                  {list.length === 0 && <p className="px-1 py-2 text-[12px] text-faint">Nobody</p>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {(byStage("waitlist").length > 0 || byStage("rejected").length > 0) && (
        <details className="mt-4">
          <summary className="cursor-pointer text-[13.5px] font-medium text-muted-foreground">
            Waiting list {byStage("waitlist").length}, turned down {byStage("rejected").length}
          </summary>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {[...byStage("waitlist"), ...byStage("rejected")].map((a) => (
              <Link key={a.id} href={`/admissions/${a.id}`}
                className="flex items-center justify-between rounded-md border border-border bg-card px-3 py-2 text-[13px] hover:border-primary/50">
                <span className="font-medium">{a.name}
                  <span className="ml-2 text-muted-foreground">{levelName.get(a.levelId)}</span></span>
                <span className={`rounded-full px-2 py-0.5 text-[12.5px] font-semibold ${a.status === "waitlist"
                  ? "bg-warning-soft text-warning" : "bg-danger/10 text-danger"}`}>
                  {STAGE_LABEL[a.status]}
                </span>
              </Link>
            ))}
          </div>
        </details>
      )}
      <RowList className="mt-5"><Row href="/admissions/setup" title="Seats and documents" sub="How many places each class has, and the papers to collect" /></RowList>
    </div>
  );
}
