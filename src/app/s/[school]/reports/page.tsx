import { rosterOf } from "@/core/placement";
import { pickerTerms } from "@/core/terms";
import { SoftLink } from "@/ui/soft-link";
import { TermPicker } from "@/ui/term-picker";
import { schoolToday } from "@/core/clock";
import Link from "next/link";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { students, scorePublications, scoreSheets, reportCards, levels, terms, academicYears, user } from "@/db/schema";
import { requireModule, getCurrentTerm } from "@/core/school-context";
import { termState } from "@/core/terms";
import { TermBanner } from "@/ui/term-banner";
import { getStructure, SECTIONS, SECTION_LABELS, type Section } from "@/core/academics";
import { getReportConfig, REPORT_CONFIG_LABELS, REPORT_CONFIG_DEFAULTS, type ReportConfig } from "@/modules/assessment/report-config";
import { Sheet, SheetForm } from "@/ui/sheet";
import { Card, Field, PageHeader, Empty, Row, RowList, SectionHead, Tabs, btnCls, btnGhostCls, inputCls } from "@/ui/kit";
import { ConfirmButton } from "@/ui/confirm";
import { cn } from "@/lib/utils";
import { releaseComponent, releaseTermReports, releasePreschoolReports, saveReportConfig, unlockScores } from "./actions";
import { skillRatings } from "@/db/schema";
import { inArray } from "drizzle-orm";

/** One send: what it is, where it stands, what is holding it, the button. */
function SendRow({ title, sent, status, waiting, action, note, main }: {
  title: string; sent?: React.ReactNode; status?: React.ReactNode; waiting?: React.ReactNode;
  action?: React.ReactNode; note?: React.ReactNode; /** the term's report cards: the one that matters most */ main?: boolean;
}) {
  return (
    <li className={cn("flex list-none items-center gap-x-4 gap-y-3 bg-card px-4 py-3", main && "flex-wrap rounded-lg p-5 shadow-[var(--shadow-md)]")}>
      <div className={cn("min-w-0 flex-1", main && "basis-64")}>
        <p className={main ? "text-[18px] font-semibold" : "text-[15.5px] font-semibold"}>{title}</p>
        <p className="mt-0.5 text-[14px]">{sent ? <span className="text-success">Sent {sent}</span> : status}</p>
        {waiting && <p className="mt-1 text-[14px] text-muted-foreground">{waiting}</p>}
        {note && <p className="mt-1 text-[14px] text-muted-foreground">{note}</p>}
      </div>
      {action && <div className={cn("shrink-0", main && "max-sm:w-full max-sm:[&_button]:w-full")}>{action}</div>}
    </li>
  );
}
/** "every class ready" / "3 of 5 classes ready" as a pill. */
function Ready({ n, of }: { n: number; of: number }) {
  const all = n === of && of > 0;
  return (
    <span className={all ? "text-success" : "text-warning"} data-nums="">
      {all ? "Every class is ready" : `${n} of ${of} classes ready`}
    </span>
  );
}

const fmtDate = (d: Date) =>
  d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Accra" });

/** REPORTS — everything that goes out to families, in one place:
 *  each release tracked separately (what, when, by whom), the readiness to
 *  release, how the paper looks, and a read-only browser of the records.
 *  Nothing is edited here except the paper's design. */
export default async function Reports({ params, searchParams }: {
  params: Promise<{ school: string }>;
  searchParams: Promise<{ c?: string; t?: string; v?: string }>;
}) {
  const { school: slug } = await params;
  const sp = await searchParams;
  const { school } = await requireModule(slug, "assessment", ["admin"]);
  const current = await getCurrentTerm(school.id);
  if (!current) return <div><PageHeader title="Report cards" />
    <Empty state="welcome" title="Set your term dates first" hint="Report cards belong to a term." action={<Link href="/settings?s=calendar" className={btnCls}>Set the dates</Link>} /></div>;
  // any term, any year — records stay findable long after a term closes
  const [allTerms, yrs] = await Promise.all([
    db.select().from(terms).where(eq(terms.schoolId, school.id)),
    db.select().from(academicYears).where(eq(academicYears.schoolId, school.id)),
  ]);
  const term = allTerms.find((x) => x.id === sp.t) ?? current;
  const viewingPast = term.id !== current.id;
  const view = sp.v === "records" || (sp.v === "design" && !viewingPast) ? sp.v : "send";
  const yearName = new Map(yrs.map((y) => [y.id, y.name]));

  const S = await getStructure(school.id);
  const lvs = await db.select().from(levels).where(eq(levels.schoolId, school.id));
  const preschool = new Set(lvs.filter((l) => l.preschool).map((l) => l.id));
  const cfg = getReportConfig(school.settings);

  const [pubs, sheets, [reportsPublished]] = await Promise.all([
    db.select().from(scorePublications).where(and(
      eq(scorePublications.schoolId, school.id), eq(scorePublications.termId, term.id))),
    db.select().from(scoreSheets).where(and(
      eq(scoreSheets.schoolId, school.id), eq(scoreSheets.termId, term.id))),
    db.select({ n: sql<number>`count(*)` }).from(reportCards)
      .where(and(eq(reportCards.schoolId, school.id), eq(reportCards.termId, term.id),
        eq(reportCards.published, true))),
  ]);
  const pubBy = new Map(pubs.map((p) => [p.componentId, p]));
  const submittedBy = new Set(sheets.filter((s) => s.submitted)
    .map((s) => `${s.classId}:${s.subjectId}:${s.componentId}`));
  const testClasses = S.classes.filter((c) => !preschool.has(c.levelId))
    .sort((a, b) => (S.levelById.get(a.levelId)?.sortOrder ?? 0) - (S.levelById.get(b.levelId)?.sortOrder ?? 0) || a.name.localeCompare(b.name));
  const testSections = SECTIONS.filter((s2) =>
    s2 !== "preschool" && testClasses.some((c) => S.sectionOfClass(c) === s2));
  const reportsN = Number(reportsPublished?.n ?? 0);

  const classReady = (classId: string, compId: string) => {
    const subs = S.effectiveSubjectIds(classId);
    const done = subs.filter((sid) => submittedBy.has(`${classId}:${sid}:${compId}`)).length;
    return { done, total: subs.length, ready: subs.length > 0 && done === subs.length };
  };
  // a class is "fully marked" for report cards when every component of its
  // section (tests + exam) is submitted for every subject it studies
  const classFullyMarked = (cl: { id: string; levelId: string }) =>
    S.componentsFor(S.sectionOfClass(cl)).every((c) => classReady(cl.id, c.id).ready);
  const unmarked = testClasses.filter((cl) => !classFullyMarked(cl)).map((cl) => cl.name);
  const [parentRow] = await db.select({ n: sql<number>`count(*)` }).from(user)
    .where(and(eq(user.schoolId, school.id), eq(user.role, "parent")));
  const parents = Number(parentRow?.n ?? 0);
  // at least 44px tall on a phone; the desktop kit size above that
  const bigBtn = cn(btnCls, "h-11 sm:h-9");
  const bigGhost = cn(btnGhostCls, "h-11 sm:h-9 disabled:pointer-events-none disabled:opacity-55");

  // preschool: their whole assessment is the skills grid, released end of term
  const preClasses = S.classes.filter((c) => preschool.has(c.levelId))
    .sort((a, b) => (S.levelById.get(a.levelId)?.sortOrder ?? 0) - (S.levelById.get(b.levelId)?.sortOrder ?? 0) || a.name.localeCompare(b.name));
  const preClassIds = preClasses.map((c) => c.id);
  const preKids = preClassIds.length
    ? await db.select({ id: students.id }).from(students).where(and(
        eq(students.schoolId, school.id), eq(students.status, "active"),
        inArray(students.classId, preClassIds)))
    : [];
  const preKidIds = preKids.map((k) => k.id);
  const [ratedKids, preReleased] = await Promise.all([
    preKidIds.length
      ? db.select({ studentId: skillRatings.studentId }).from(skillRatings).where(and(
          eq(skillRatings.termId, term.id), inArray(skillRatings.studentId, preKidIds)))
      : [],
    preKidIds.length
      ? db.select({ studentId: reportCards.studentId, publishedAt: reportCards.publishedAt })
          .from(reportCards).where(and(eq(reportCards.termId, term.id),
            eq(reportCards.published, true), inArray(reportCards.studentId, preKidIds)))
      : [],
  ]);
  const ratedCount = new Set(ratedKids.map((r) => r.studentId)).size;
  const preReleasedAt = preReleased.map((r) => r.publishedAt).filter((d): d is Date => !!d)
    .sort((a, b) => +a - +b).at(-1) ?? null;

  const allClasses = [...preClasses, ...testClasses];
  const activeClass = allClasses.find((c) => c.id === sp.c) ?? testClasses[0] ?? preClasses[0];
  // the children of that class in THAT term
  const roster = view === "records" && activeClass ? await rosterOf(school.id, activeClass.id, term) : [];
  const withReport = new Set((await db.select({ studentId: reportCards.studentId })
    .from(reportCards).where(and(eq(reportCards.schoolId, school.id),
      eq(reportCards.termId, term.id), eq(reportCards.published, true))))
    .map((r) => r.studentId));

  return (
    <div>
      <PageHeader title="Report cards" sub="Send results to parents, and find any card already sent."
        action={view === "design" ? (
          <Sheet id="design" label="Choose what shows" title="What every report card shows">
            <SheetForm action={saveReportConfig.bind(null, slug)} save="Save">
              <div className="divide-y divide-border">
                {(Object.keys(REPORT_CONFIG_DEFAULTS) as (keyof ReportConfig)[]).map((k) => (
                  <label key={k} className="flex min-h-12 items-center gap-3 text-[15.5px]"><input type="checkbox" name={`cfg_${k}`} defaultChecked={cfg[k]} /> {REPORT_CONFIG_LABELS[k]}</label>
                ))}
              </div>
            </SheetForm>
          </Sheet>
        ) : undefined} />
      <Tabs active={view} tabs={[
        { key: "send", label: viewingPast ? "What was sent" : "Send", href: `/reports?t=${term.id}` },
        { key: "records", label: "Children", href: `/reports?v=records&t=${term.id}` },
        ...(viewingPast ? [] : [{ key: "design", label: "Design", href: "/reports?v=design" }]),
      ]} />
      {view !== "design" && <TermPicker className="mb-4" terms={await pickerTerms(school.id, term.id)} active={term.id} />}
      {viewingPast && <TermBanner term={{ ...term, state: termState(term, schoolToday(school)), year: { name: yearName.get(term.yearId) ?? "" } }} />}

      {/* ── what goes to parents: the report cards first, each class test under them ── */}
      {view === "send" && <section className="mb-6">
        <ul>
          {/* end-of-term report card — its own, separate send */}
          <SendRow main title={`${term.name} report cards`}
            sent={reportsN > 0 ? <>to {reportsN} families{term.scoresLocked ? ". Scores are locked" : ". Scores are open for correction"}</> : undefined}
            status={<Ready n={testClasses.length - unmarked.length} of={testClasses.length} />}
            waiting={unmarked.length > 0 ? <>Still being marked: {unmarked.join(", ")}</> : undefined}
            note={reportsN || viewingPast ? undefined : "One tap adds up every mark, sends each parent their child's card and locks the scores."}
            action={!viewingPast ? (
              <form action={releaseTermReports.bind(null, slug)}>
                <ConfirmButton className={reportsN ? bigGhost : bigBtn}
                  title={`Send ${term.name} report cards to parents?`}
                  body={`${testClasses.length + preClasses.length} classes.${unmarked.length
                    ? ` ${unmarked.join(", ")} ${unmarked.length === 1 ? "is" : "are"} not fully marked and will go out incomplete.` : ""} Scores lock after this. ${parents} parents get a message.`}
                  confirmLabel="Send" cancelLabel="Wait">
                  {reportsN ? "Send again" : "Send report cards"}
                </ConfirmButton>
              </form>
            ) : undefined} />
        </ul>
        {!viewingPast && unmarked.length > 0 && <p className="mt-3 px-1"><Link href="/assessment/matrix" className="text-[14.5px] font-medium text-primary">See which scores are missing →</Link></p>}
        <SectionHead title="Class tests" sub={viewingPast ? undefined : "send each one when it is marked"} />
        <ul className="divide-y divide-border overflow-hidden rounded-lg shadow-[var(--shadow-sm)]">
          {testSections.map((sec) => (
            S.componentsFor(sec as Section).filter((c) => !c.isExam).map((c) => {
              const secClasses = testClasses.filter((cl) => S.sectionOfClass(cl) === sec);
              const readiness = secClasses.map((cl) => ({ cl, ...classReady(cl.id, c.id) }));
              const readyCount = readiness.filter((r) => r.ready).length;
              const gaps = readiness.filter((r) => !r.ready);
              const allReady = secClasses.length > 0 && gaps.length === 0;
              const p = pubBy.get(c.id);
              return (
                <SendRow key={`${sec}:${c.id}`} title={`${c.name}, ${SECTION_LABELS[sec as Section]}`}
                  sent={p ? <>{fmtDate(p.publishedAt)} by {p.publishedBy}</> : undefined}
                  status={<Ready n={readyCount} of={secClasses.length} />}
                  waiting={!p && gaps.length > 0 ? <>Waiting for {gaps.slice(0, 3).map((g) => g.cl.name).join(", ")}{gaps.length > 3 ? ` and ${gaps.length - 3} more` : ""}</> : undefined}
                  action={!p && !viewingPast ? (
                    <form action={releaseComponent.bind(null, slug, c.id)}>
                      <ConfirmButton className={bigGhost} disabled={!allReady}
                        title={`Send ${c.name} results to ${parents} parents?`}
                        body="Every class has submitted. Parents get a message; there is no un-send."
                        confirmLabel="Send">
                        Send
                      </ConfirmButton>
                    </form>
                  ) : undefined} />
              );
            })
          ))}

          {/* preschool — skills-based, so their send IS the end-of-term report card */}
          {preClasses.length > 0 && (
            <SendRow title="Preschool skills report"
              sent={preReleased.length > 0 ? <>to {preReleased.length} of {preKidIds.length} children{preReleasedAt ? ` · ${fmtDate(preReleasedAt)}` : ""}</> : undefined}
              status={<span className={`${ratedCount === preKidIds.length && preKidIds.length > 0 ? "text-success" : "text-warning"}`} data-nums="">{ratedCount} of {preKidIds.length} children rated</span>}
                            action={!viewingPast ? (
                <form action={releasePreschoolReports.bind(null, slug)}>
                  <ConfirmButton className={bigGhost}
                    title={`Send preschool skills reports to ${parents} parents?`}
                    body={`${ratedCount} of ${preKidIds.length} children have been rated; children with nothing rated are skipped. Parents get a message.`}
                    confirmLabel="Send">
                    {preReleased.length ? "Send again" : "Send"}
                  </ConfirmButton>
                </form>
              ) : undefined} />
          )}

        </ul>

        <div>
          <div>
            {/* unlock — the lock is on the term, so this reopens every class; the
                class named here is what the audit line records */}
            {!viewingPast && term.scoresLocked && (
              <div className="mt-6"><Sheet id="unlock" look="ghost" label="Unlock the scores" title="Unlock the scores" sub="To correct a mark after the report cards went out.">
                <SheetForm action={unlockScores.bind(null, slug)} save="Unlock scores" pending="Unlocking…">
                  <Field label="Which class is it for?"><select name="classId" className={inputCls}>{allClasses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
                  <Field label="Why?"><input name="reason" required maxLength={200} placeholder="Maths exam mark entered wrongly for Ama" className={inputCls} /></Field>
                  <p className="text-[14.5px] text-muted-foreground">Every class opens again, because the whole term is locked together. The reason is written down with your name. Send the report cards again when the change is done.</p>
                </SheetForm>
              </Sheet></div>
            )}
          </div>
        </div>
      </section>}

      {/* ── how the paper looks ── */}
      {view === "design" && <>
        <RowList>
          {(Object.keys(REPORT_CONFIG_DEFAULTS) as (keyof ReportConfig)[]).map((k) => (
            <Row key={k} title={REPORT_CONFIG_LABELS[k]} trailing={<span className={cfg[k] ? "text-[14.5px] font-medium text-success" : "text-[14.5px] text-muted-foreground"}>{cfg[k] ? "Shown" : "Hidden"}</span>} />
          ))}
        </RowList>
        <p className="mt-3 px-1"><Link href="/settings?s=identity" className="text-[14.5px] font-medium text-primary">Change the crest and colour</Link></p>
      </>}

      {/* ── read-only records browser ── */}
      {view === "records" && <Card>
        <h2 className="font-semibold">{activeClass?.name ?? "The records"} <span className="text-[14px] font-normal text-muted-foreground" data-nums="">{roster.length} children</span></h2>
        <div className="chip-row mt-3 flex flex-wrap gap-1.5">
          {allClasses.map((c) => (
            <SoftLink key={c.id} href={`/reports?v=records&c=${c.id}&t=${term.id}`}
              className={`inline-flex min-h-11 items-center rounded-md border px-3 text-[13.5px] font-medium sm:min-h-0 sm:py-1 ${c.id === activeClass?.id
                ? "border-primary/40 bg-brand-container text-on-brand-container" : "border-border hover:bg-muted"}`}>
              {c.name}
            </SoftLink>
          ))}
        </div>
        <div className="-mx-5 -mb-5 mt-3 divide-y divide-border border-t border-border">
          {roster.map((r) => withReport.has(r.id)
            ? <Row key={r.id} href={`/students/${r.id}/report/${term.id}`} title={`${r.lastName}, ${r.firstName}`} trailing={<span className="text-[14px] font-medium text-primary">Report card</span>} />
            : <Row key={r.id} href={`/students/${r.id}/performance/${term.id}`} title={`${r.lastName}, ${r.firstName}`} trailing={<span className="text-[14px] text-muted-foreground">Marks so far</span>} />)}
          {roster.length === 0 && <p className="px-5 py-4 text-[15px] text-muted-foreground">Nobody was in this class that term.</p>}
        </div>
      </Card>}
    </div>
  );
}
