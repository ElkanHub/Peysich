import { getPlan, scoreSheetStatus } from "@/core/term-plan";
import { fmtDate } from "@/lib/day";
import Link from "next/link";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { levels, students, scoreSheets, componentScores } from "@/db/schema";
import { requireModule, getCurrentTerm, getTeacherScope } from "@/core/school-context";
import { getStructure } from "@/core/academics";
import { Card, Empty, PageHeader, Row, RowList, SectionHead, Tabs, btnCls, btnGhostCls } from "@/ui/kit";

/** Scores. A teacher sees their classes and subjects and enters marks. The head
 *  sees one line a class, then a class by subject or by child. */
export default async function Assessment({ params, searchParams }: {
  params: Promise<{ school: string }>;
  searchParams: Promise<{ view?: string; c?: string }>;
}) {
  const { school: slug } = await params;
  const sp = await searchParams;
  const { school, user } = await requireModule(slug, "assessment", ["admin", "teacher"]);
  const scope = user.role === "teacher" ? await getTeacherScope(school.id, user.id) : undefined;
  const term = await getCurrentTerm(school.id);
  const due = term ? (await getPlan(term.id)).find((p) => p.kind === "scores_due")?.startsOn : undefined;
  const S = await getStructure(school.id);
  const lvs = await db.select().from(levels).where(eq(levels.schoolId, school.id));
  const preschool = new Set(lvs.filter((l) => l.preschool).map((l) => l.id));
  const byLevel = (a: typeof S.classes[number], b: typeof S.classes[number]) =>
    (S.levelById.get(a.levelId)?.sortOrder ?? 0) - (S.levelById.get(b.levelId)?.sortOrder ?? 0)
    || a.name.localeCompare(b.name);

  /* ── TEACHER: entry sheets for their classes, unchanged flow ── */
  if (scope !== undefined) {
    const cls = S.classes.filter((c) => scope?.allClassIds.has(c.id)).sort(byLevel);
    const subjectsFor = (classId: string) => {
      const eff = S.effectiveSubjectIds(classId)
        .map((id) => S.subjectById.get(id)!).filter(Boolean)
        .sort((a, b) => a.name.localeCompare(b.name));
      return scope!.homeroomIds.has(classId)
        ? eff
        : eff.filter((su) => scope!.cells.some((ce) => ce.classId === classId && ce.subjectId === su.id));
    };
    const open = !!term && !term.scoresLocked;
    const missing = open ? (await scoreSheetStatus(school.id, term.id)) : null;
    const lacks = new Set(missing?.missing.map((m) => `${m.classId}:${m.subjectId}`));
    return (
      <div className="max-w-3xl">
        <PageHeader title="Scores" sub={!term ? "No term is open yet." : term.scoresLocked ? `${term.name} is closed. You can read the marks.` : `Tap a subject to enter marks${due ? `. All due ${fmtDate(due, { weekday: true })}` : ""}.`} />
        {cls.map((c) => {
          const subs = preschool.has(c.levelId) ? [] : subjectsFor(c.id);
          return (
            <section key={c.id} className="mb-5">
              <SectionHead title={c.name} sub={scope?.homeroomIds.has(c.id) ? "your class" : undefined} className="mt-0" />
              <RowList>
                {preschool.has(c.levelId) && (scope?.homeroomIds.has(c.id)
                  ? <Row href={`/assessment/skills/${c.id}`} title="Skills" sub="Preschool children are rated, not marked" />
                  : <p className="px-4 py-3 text-[14.5px] text-muted-foreground">The class teacher rates this class.</p>)}
                {subs.map((s) => <Row key={s.id} href={`/assessment/${c.id}/${s.id}`} title={s.name}
                  sub={!open ? undefined : lacks.has(`${c.id}:${s.id}`) ? "Exam marks not finished" : "All exam marks are in"} />)}
                {!preschool.has(c.levelId) && subs.length === 0 && <p className="px-4 py-3 text-[14.5px] text-muted-foreground">No subject here is yours yet.</p>}
              </RowList>
            </section>
          );
        })}
        {cls.length === 0 && <Empty title="No classes are yours yet" hint="Ask the head to add you under Staff, Who teaches what." />}
      </div>
    );
  }

  /* ── ADMIN ── */
  if (!term) return (
    <div><PageHeader title="Scores" />
      <Empty state="welcome" title="Set your term dates first" hint="Scores belong to a term." action={<Link href="/settings?s=calendar" className={btnCls}>Set the dates</Link>} /></div>
  );
  const active = S.classes.find((c) => c.id === sp.c && !preschool.has(c.levelId));

  /* one class: its subjects, or its children */
  if (active) {
    const view = sp.view === "students" ? "students" : "subjects";
    return (
      <div className="max-w-4xl">
        <PageHeader title={active.name} back={{ href: "/assessment", label: "Scores" }} sub={`${term.name}${term.scoresLocked ? ", closed" : ""}`} />
        <Tabs active={view} tabs={[{ key: "subjects", label: "Subjects", href: `/assessment?c=${active.id}` }, { key: "students", label: "Children", href: `/assessment?c=${active.id}&view=students` }]} />
        {view === "students" ? <StudentsView schoolId={school.id} termId={term.id} S={S} classId={active.id} />
          : <SubjectsView S={S} classId={active.id} termId={term.id} schoolId={school.id} />}
      </div>
    );
  }

  /* the school: one line a class */
  const [{ sheets, missing }, rosterCounts] = await Promise.all([
    scoreSheetStatus(school.id, term.id),
    db.select({ classId: students.classId, n: sql<number>`count(*)` }).from(students)
      .where(and(eq(students.schoolId, school.id), eq(students.status, "active"))).groupBy(students.classId),
  ]);
  const rosterN = new Map(rosterCounts.map((r) => [r.classId, Number(r.n)]));
  const count = (xs: { classId: string }[], id: string) => xs.filter((x) => x.classId === id).length;
  const rows = [...S.classes].sort(byLevel);
  return (
    <div className="max-w-4xl">
      <PageHeader title="Scores" sub={`${term.name}${term.scoresLocked ? " is closed" : due ? `. Due ${fmtDate(due, { weekday: true })}` : ""}. Tap a class to see its marks.`} />
      {sheets.length > 0 && (
        <Card className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1 basis-56">
            <p className="text-[16px] font-semibold" data-nums="">{missing.length ? `${sheets.length - missing.length} of ${sheets.length} exam sheets are in` : "Every exam sheet is in"}</p>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-success" style={{ width: `${((sheets.length - missing.length) / sheets.length) * 100}%` }} /></div>
          </div>
          {missing.length ? <Link href="/assessment/matrix" className={btnGhostCls}>See what is missing</Link> : <Link href="/reports" className={btnCls}>Send report cards</Link>}
        </Card>
      )}
      {rows.length === 0 ? (
        <Empty title="No classes yet" hint="Choose your classes and their subjects are added for you." action={<Link href="/settings?s=classes" className={btnCls}>Choose classes</Link>} />
      ) : (
        <RowList>
          {rows.map((c) => {
            const all = count(sheets, c.id), left = count(missing, c.id), kids = rosterN.get(c.id) ?? 0;
            return preschool.has(c.levelId)
              ? <Row key={c.id} href={`/assessment/skills/${c.id}`} title={c.name} sub="Rated on skills, not marks" />
              : <Row key={c.id} href={`/assessment?c=${c.id}`} title={c.name} sub={kids ? `${kids} children, ${S.effectiveSubjectIds(c.id).length} subjects` : "No children yet"}
                  trailing={all ? <span className={`text-[14px] font-medium ${left ? "text-warning" : "text-success"}`} data-nums="">{left ? `${left} missing` : "All in ✓"}</span> : undefined} />;
          })}
        </RowList>
      )}
      <p className="mt-4 text-[14.5px] text-muted-foreground">
        Sending results to parents is under <Link href="/reports" className="font-medium text-primary">Report cards</Link>. How much each test counts is under <Link href="/settings/assessment" className="font-medium text-primary">Tests and exams</Link>.
      </p>
    </div>
  );
}

/* ── the children of a class: whose marks are complete, and their record ── */
async function StudentsView({ schoolId, termId, S, classId }: {
  schoolId: string; termId: string; S: Awaited<ReturnType<typeof getStructure>>; classId: string;
}) {
  const comps = S.componentsFor(S.sectionOfClass(S.classById.get(classId)!)), subjectIds = S.effectiveSubjectIds(classId);
  const [roster, marks] = await Promise.all([
    db.select({ id: students.id, firstName: students.firstName, lastName: students.lastName }).from(students)
      .where(and(eq(students.schoolId, schoolId), eq(students.classId, classId), eq(students.status, "active"))).orderBy(students.lastName, students.firstName),
    db.select({ studentId: componentScores.studentId, n: sql<number>`count(*)` }).from(componentScores)
      .where(and(eq(componentScores.termId, termId), eq(componentScores.classId, classId))).groupBy(componentScores.studentId),
  ]);
  const has = new Map(marks.map((m) => [m.studentId, Number(m.n)])), full = comps.length * subjectIds.length;
  if (!roster.length) return <Empty title="No children in this class yet" />;
  return (
    <>
      <p className="mb-3 text-[14.5px] text-muted-foreground">Tap a child to see their record as the family will see it.</p>
      <RowList>
        {roster.map((r) => {
          const left = Math.max(0, full - (has.get(r.id) ?? 0));
          return <Row key={r.id} href={`/students/${r.id}/performance/${termId}`} title={`${r.lastName}, ${r.firstName}`}
            trailing={<span className={`text-[14px] ${left ? "text-muted-foreground" : "font-medium text-success"}`} data-nums="">{left ? `${left} mark${left === 1 ? "" : "s"} to come` : "All in ✓"}</span>} />;
        })}
      </RowList>
    </>
  );
}

/* ── the subjects of a class: who teaches each, and which tests are in ── */
async function SubjectsView({ S, classId, termId, schoolId }: {
  S: Awaited<ReturnType<typeof getStructure>>; classId: string; termId: string; schoolId: string;
}) {
  const comps = S.componentsFor(S.sectionOfClass(S.classById.get(classId)!));
  const [counts, sheets, [kids]] = await Promise.all([
    db.select({ subjectId: componentScores.subjectId, componentId: componentScores.componentId, n: sql<number>`count(*)` }).from(componentScores)
      .where(and(eq(componentScores.termId, termId), eq(componentScores.classId, classId))).groupBy(componentScores.subjectId, componentScores.componentId),
    db.select().from(scoreSheets).where(and(eq(scoreSheets.schoolId, schoolId), eq(scoreSheets.termId, termId), eq(scoreSheets.classId, classId))),
    db.select({ n: sql<number>`count(*)` }).from(students).where(and(eq(students.schoolId, schoolId), eq(students.classId, classId), eq(students.status, "active"))),
  ]);
  const nBy = new Map(counts.map((c) => [`${c.subjectId}:${c.componentId}`, Number(c.n)])), locked = new Set(sheets.filter((s) => s.submitted).map((s) => `${s.subjectId}:${s.componentId}`));
  const total = Number(kids?.n ?? 0);
  const subs = S.effectiveSubjectIds(classId).map((id) => S.subjectById.get(id)!).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  if (!subs.length) return <Empty title="No subjects yet" action={<Link href="/settings/timetable?v=subjects" className={btnCls}>Choose the subjects</Link>} />;
  return (
    <RowList>
      {subs.map((sub) => (
        <Link key={sub.id} href={`/assessment/${classId}/${sub.id}`} className="block px-4 py-3 hover:bg-muted/50 active:bg-muted">
          <span className="flex items-baseline justify-between gap-3">
            <span className="text-[15.5px] font-semibold">{sub.name}</span>
            <span className="truncate text-[13.5px] text-muted-foreground">{S.staffById.get(S.teacherFor(classId, sub.id) ?? "")?.name ?? "No teacher yet"}</span>
          </span>
          <span className="mt-2 grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.max(1, comps.length)}, minmax(0, 1fr))` }}>
            {comps.map((c) => {
              const n = nBy.get(`${sub.id}:${c.id}`) ?? 0, done = locked.has(`${sub.id}:${c.id}`) || (total > 0 && n >= total);
              return (
                <span key={c.id} className="min-w-0">
                  <span className="block h-1.5 overflow-hidden rounded-full bg-muted"><span className={`block h-full rounded-full ${done ? "bg-success" : "bg-warning"}`} style={{ width: `${total ? Math.min(100, (n / total) * 100) : 0}%` }} /></span>
                  <span className="mt-1 block truncate text-[13px]">{c.isExam ? "Exam" : c.name}</span>
                  <span className={`block text-[13px] ${done ? "text-success" : n ? "text-warning" : "text-muted-foreground"}`} data-nums="">{done ? "All in" : n ? `${n} of ${total}` : "None yet"}</span>
                </span>
              );
            })}
          </span>
        </Link>
      ))}
    </RowList>
  );
}
