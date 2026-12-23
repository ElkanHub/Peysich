import { classDuring, classesDuring, rosterOf } from "@/core/placement";
import { getViewingTerm, pickerTerms } from "@/core/terms";
import { Filters, Pagination } from "@/ui/list-controls";
import { TermPicker } from "@/ui/term-picker";
import { schoolToday } from "@/core/clock";
import { eq, and, desc, sql, inArray, gte, lte } from "drizzle-orm";
import { db } from "@/db";
import { assignments, classes, enrollments, levels, subjects, submissions } from "@/db/schema";
import { requireModule, getTeacherScope } from "@/core/school-context";
import { getParentChildren, getStudentSelf } from "@/core/portal";
import { getStructure } from "@/core/academics";
import { getHomeworkConfig } from "@/modules/homework/config";
import { mondayOf } from "@/core/calendar";
import Link from "next/link";
import { createHomework, saveHomeworkConfig } from "./actions";
import { SetHomeworkForm } from "./set-form";
import { Card, DataTable, PageHeader, Empty, Stat, StatStrip, Row, RowList, Tr, Td, btnCls } from "@/ui/kit";
import { SubmitButton } from "@/ui/feedback";

const dayWord = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export default async function Homework({ params, searchParams }: {
  params: Promise<{ school: string }>;
  searchParams: Promise<{ subject?: string; child?: string; c?: string; t?: string; page?: string }>;
}) {
  const { school: slug } = await params;
  const sp = await searchParams;
  const { school, user } = await requireModule(slug, "homework");
  const cfg = getHomeworkConfig(school.settings);
  const today = schoolToday(school);
  // homework belongs to a term: the class a child has moved into keeps none of
  // what was set for last year's children in it
  const term = await getViewingTerm(school.id, sp.t);
  if (!term) return <Empty state="welcome" title="No academic year yet" hint="Homework is kept by term. Set the term dates under School settings first." />;
  const inTerm = and(gte(assignments.dueDate, term.startsAt), lte(assignments.dueDate, term.endsAt));
  const picker = <TermPicker terms={await pickerTerms(school.id, term.id)} active={term.id} drop={["page"]} />;
  const keep = sp.t ? `&t=${sp.t}` : "";

  // ── student: MY class only, filterable by subject ──
  if (user.role === "student") {
    const me = await getStudentSelf(school.id, user.id);
    const myClass = me ? await classDuring(school.id, me.id, term) : null;
    if (!me || !myClass) return <Empty title="No class yet" hint="Please contact the school office." />;
    const rows = await db.select({
      id: assignments.id, title: assignments.title, dueDate: assignments.dueDate,
      subject: subjects.name, subjectId: assignments.subjectId,
    }).from(assignments)
      .leftJoin(subjects, eq(assignments.subjectId, subjects.id))
      .where(and(eq(assignments.schoolId, school.id), eq(assignments.classId, myClass), inTerm))
      .orderBy(desc(assignments.dueDate)).limit(80);
    const subjectsHere = [...new Map(rows.map((r) => [r.subjectId, r.subject ?? ""])).entries()]
      .sort((a, b) => (a[1] ?? "").localeCompare(b[1] ?? ""));
    const shown = sp.subject ? rows.filter((r) => r.subjectId === sp.subject) : rows;
    const mine = shown.length
      ? await db.select().from(submissions).where(and(
          eq(submissions.studentId, me.id),
          inArray(submissions.assignmentId, shown.map((r) => r.id))))
      : [];
    const done = new Set(mine.map((s) => s.assignmentId));
    return (
      <div className="max-w-2xl">
        <PageHeader title="Homework" sub={`What ${me.firstName}'s class was set`} action={picker} />
        <div className="chip-row mb-4 flex flex-wrap gap-1.5">
          <Link href={`/homework?${keep.slice(1)}`} className={`rounded-full px-3 py-1 text-[13.5px] font-medium ${!sp.subject ? "bg-brand-container text-on-brand-container" : "border border-border hover:bg-muted"}`}>
            All subjects
          </Link>
          {subjectsHere.map(([id, name]) => (
            <Link key={id} href={`/homework?subject=${id}${keep}`}
              className={`rounded-full px-3 py-1 text-[13.5px] font-medium ${sp.subject === id ? "bg-brand-container text-on-brand-container" : "border border-border hover:bg-muted"}`}>
              {name}
            </Link>
          ))}
        </div>
        <ul className="space-y-2">
          {shown.map((r) => (
            <li key={r.id}>
              <Link href={`/homework/${r.id}`} className="block rounded-lg border border-border bg-card px-4 py-2.5 transition-colors hover:border-border-strong">
                <span className="flex items-center justify-between gap-2">
                  <span className="min-w-0">
                    <span className="font-medium">{r.title}</span>
                    <span className="ml-2 text-[13.5px] text-muted-foreground">{r.subject}</span>
                  </span>
                  <span className={`shrink-0 text-[13.5px] font-medium ${done.has(r.id) ? "text-success"
                    : r.dueDate < today ? "text-danger" : "text-muted-foreground"}`} data-nums="">
                    {done.has(r.id) ? "Handed in ✓" : r.dueDate < today ? `was due ${dayWord(r.dueDate)}` : `due ${dayWord(r.dueDate)}`}
                  </span>
                </span>
              </Link>
            </li>
          ))}
          {shown.length === 0 && <Empty title="No homework here" hint="Nothing set for this subject recently." />}
        </ul>
      </div>
    );
  }

  // ── parent: my children's classes only, filter by child + subject ──
  if (user.role === "parent") {
    const kids = await getParentChildren(school.id, user.id);
    const at = await classesDuring(school.id, kids.map((k) => k.id), term);
    const withClass = kids.filter((k) => at.has(k.id)).map((k) => ({ ...k, classId: at.get(k.id)! }));
    const classIds = [...new Set(withClass.map((k) => k.classId))] as string[];
    const rows = classIds.length
      ? await db.select({
          id: assignments.id, title: assignments.title, dueDate: assignments.dueDate,
          classId: assignments.classId, subject: subjects.name, subjectId: assignments.subjectId,
        }).from(assignments)
          .leftJoin(subjects, eq(assignments.subjectId, subjects.id))
          .where(and(eq(assignments.schoolId, school.id), inArray(assignments.classId, classIds), inTerm))
          .orderBy(desc(assignments.dueDate)).limit(200)
      : [];
    const subjectsHere = [...new Map(rows.map((r) => [r.subjectId, r.subject ?? ""])).entries()]
      .sort((a, b) => (a[1] ?? "").localeCompare(b[1] ?? ""));
    const shownKids = sp.child ? withClass.filter((k) => k.id === sp.child) : withClass;
    const subs = rows.length && cfg.recordSubmissions
      ? await db.select({ assignmentId: submissions.assignmentId, studentId: submissions.studentId })
          .from(submissions).where(inArray(submissions.assignmentId, rows.map((r) => r.id)))
      : [];
    const handedIn = new Set(subs.map((s) => `${s.assignmentId}:${s.studentId}`));
    const q = (child?: string, subject?: string) =>
      `/homework?${[child && `child=${child}`, subject && `subject=${subject}`, sp.t && `t=${sp.t}`].filter(Boolean).join("&")}`;

    return (
      <div className="max-w-2xl">
        <PageHeader title="Homework" sub="What has been set for your children" action={picker} />
        <div className="mb-2 flex flex-wrap gap-1.5">
          <Link href={q(undefined, sp.subject)} className={`rounded-full px-3 py-1 text-[13.5px] font-medium ${!sp.child ? "bg-brand-container text-on-brand-container" : "border border-border hover:bg-muted"}`}>
            All children
          </Link>
          {withClass.map((k) => (
            <Link key={k.id} href={q(k.id, sp.subject)}
              className={`rounded-full px-3 py-1 text-[13.5px] font-medium ${sp.child === k.id ? "bg-brand-container text-on-brand-container" : "border border-border hover:bg-muted"}`}>
              {k.firstName} · {k.className}
            </Link>
          ))}
        </div>
        <div className="chip-row mb-4 flex flex-wrap gap-1.5">
          <Link href={q(sp.child)} className={`rounded-full px-2.5 py-0.5 text-[13px] ${!sp.subject ? "bg-muted font-medium" : "border border-border hover:bg-muted"}`}>
            All subjects
          </Link>
          {subjectsHere.map(([id, name]) => (
            <Link key={id} href={q(sp.child, id)}
              className={`rounded-full px-2.5 py-0.5 text-[13px] ${sp.subject === id ? "bg-muted font-medium" : "border border-border hover:bg-muted"}`}>
              {name}
            </Link>
          ))}
        </div>
        {shownKids.map((k) => {
          const kidRows = rows
            .filter((r) => r.classId === k.classId)
            .filter((r) => !sp.subject || r.subjectId === sp.subject)
            .slice(0, sp.child ? 200 : 10);
          return (
            <Card key={k.id} className="mb-4">
              <h2 className="font-semibold">{k.firstName} {k.lastName}
                <span className="ml-2 text-[13px] font-normal text-muted-foreground">{k.className}</span></h2>
              <ul className="mt-2 divide-y divide-border text-sm">
                {kidRows.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2 py-1.5">
                    <span className="min-w-0">
                      <span className="font-medium">{r.title}</span>
                      <span className="ml-2 text-[13px] text-muted-foreground">{r.subject} · due {dayWord(r.dueDate)}</span>
                    </span>
                    {cfg.recordSubmissions && (
                      handedIn.has(`${r.id}:${k.id}`)
                        ? <span className="shrink-0 text-[13px] font-medium text-success">Handed in ✓</span>
                        : <span className={`shrink-0 text-[13px] ${r.dueDate < today ? "text-danger" : "text-muted-foreground"}`}>
                            {r.dueDate < today ? "not handed in" : "pending"}
                          </span>
                    )}
                  </li>
                ))}
                {kidRows.length === 0 && (
                  <li className="py-1.5 text-muted-foreground">No homework set in {term.name}.</li>
                )}
              </ul>
            </Card>
          );
        })}
        {withClass.length === 0 && <Empty title="No children linked" hint="Please contact the school office." />}
      </div>
    );
  }

  // ── shared staff data ──
  const [allCls, allSubs] = await Promise.all([
    db.select({ id: classes.id, name: classes.name, sortOrder: levels.sortOrder })
      .from(classes).innerJoin(levels, eq(classes.levelId, levels.id))
      .where(eq(classes.schoolId, school.id)),
    db.select().from(subjects).where(eq(subjects.schoolId, school.id)).orderBy(subjects.name),
  ]);
  const clsOrdered = [...allCls].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));

  // ── teacher: only the classes they are assigned to ──
  if (user.role === "teacher") {
    const scope = await getTeacherScope(school.id, user.id);
    const myCls = clsOrdered.filter((c) => scope?.allClassIds.has(c.id));
    if (!myCls.length)
      return <Empty title="No classes assigned" hint="Homework covers the classes you teach — ask your admin to set who teaches what." />;
    const S = await getStructure(school.id);
    // class × subject this teacher can set for: their allocations + everything
    // a homeroom takes (class-teacher mode)
    const pairs = [...scope!.cells];
    for (const hid of scope!.homeroomIds) for (const sid of S.effectiveSubjectIds(hid)) pairs.push({ classId: hid, subjectId: sid });
    const [last] = await db.select({ classId: assignments.classId }).from(assignments)
      .where(and(eq(assignments.schoolId, school.id), eq(assignments.createdBy, user.id)))
      .orderBy(desc(assignments.createdAt)).limit(1);
    const defaultClassId = myCls.find((c) => c.id === last?.classId)?.id ?? myCls[0].id;
    const tomorrow = new Date(new Date(`${today}T12:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10);
    const rows = await db.select({
      id: assignments.id, title: assignments.title, dueDate: assignments.dueDate,
      className: classes.name, subject: subjects.name,
    }).from(assignments)
      .leftJoin(classes, eq(assignments.classId, classes.id))
      .leftJoin(subjects, eq(assignments.subjectId, subjects.id))
      .where(and(eq(assignments.schoolId, school.id),
        inArray(assignments.classId, myCls.map((c) => c.id)), inTerm))
      .orderBy(desc(assignments.dueDate)).limit(100);
    const counts = rows.length
      ? await db.select({ assignmentId: submissions.assignmentId, n: sql<number>`count(*)` })
          .from(submissions).where(inArray(submissions.assignmentId, rows.map((r) => r.id)))
          .groupBy(submissions.assignmentId)
      : [];
    const nOf = new Map(counts.map((c) => [c.assignmentId, Number(c.n)]));

    return (
      <div className="max-w-3xl">
        <PageHeader title="Homework" sub={`Your classes: ${myCls.map((c) => c.name).join(", ")}`}
          action={<span className="flex flex-wrap gap-2 max-sm:w-full">{picker}{term.writable && <a href="#set" className={btnCls + " h-10 md:hidden"}>Set homework</a>}</span>} />
        {rows.length === 0 ? (
          <Empty art="empty-homework" title="Nothing set yet"
            hint={term.writable ? "Set homework below and parents hear about it tonight." : `Nothing was set in ${term.name}, ${term.year.name}.`} />
        ) : (<>
          <RowList className="md:hidden">
            {rows.map((r) => (
              <Row key={r.id} href={`/homework/${r.id}`}
                lead={<span className="flex h-10 w-10 flex-col items-center justify-center rounded-lg bg-muted font-mono text-[10px] font-semibold uppercase leading-tight text-muted-foreground" data-nums="">
                  <span>{new Date(r.dueDate + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short" })}</span>
                  <span className="text-[13px] text-foreground">{r.dueDate.slice(8, 10)}</span>
                </span>}
                title={r.title}
                sub={`${r.className} · ${r.subject}${cfg.recordSubmissions ? ` · ${nOf.get(r.id) ?? 0} handed in` : ""}`} />
            ))}
          </RowList>
          <div className="max-md:hidden">
          <DataTable head={["Title", "Class", "Subject", "Due", cfg.recordSubmissions ? "Hand-ins" : ""]}>
            {rows.map((r) => (
              <Tr key={r.id}>
                <Td className="font-medium"><Link href={`/homework/${r.id}`} className="text-primary underline-offset-2 hover:underline">{r.title}</Link></Td>
                <Td>{r.className}</Td><Td>{r.subject}</Td>
                <Td>{dayWord(r.dueDate)}</Td><Td>{cfg.recordSubmissions ? nOf.get(r.id) ?? 0 : ""}</Td>
              </Tr>
            ))}
          </DataTable>
          </div>
        </>)}
        {term.writable && <Card className="mt-5 scroll-mt-20" id="set">
          <h2 className="font-semibold">Set homework</h2>
          <p className="mt-0.5 text-[13.5px] text-muted-foreground">Due tomorrow, for the class you used last — change either if you need to.</p>
          <SetHomeworkForm action={createHomework.bind(null, slug)}
            classes={myCls.map((c) => ({ id: c.id, name: c.name }))}
            subjects={allSubs.map((s) => ({ id: s.id, name: s.name }))}
            pairs={pairs} defaultClassId={defaultClassId} defaultDue={tomorrow} />
        </Card>}
      </div>
    );
  }

  // ── admin: every class in one list, then one class at a time ──
  const active = clsOrdered.find((c) => c.id === sp.c);
  if (active) {
    const page = Math.max(1, Number(sp.page) || 1), PER = 25;
    const where = and(eq(assignments.schoolId, school.id), eq(assignments.classId, active.id), inTerm, sp.subject ? eq(assignments.subjectId, sp.subject) : undefined);
    const [rows, [n], roster] = await Promise.all([
      db.select({ id: assignments.id, title: assignments.title, dueDate: assignments.dueDate, subject: subjects.name,
        handed: sql<number>`(select count(*) from submissions s where s.assignment_id = ${assignments.id})` })
        .from(assignments).leftJoin(subjects, eq(assignments.subjectId, subjects.id)).where(where)
        .orderBy(desc(assignments.dueDate)).limit(PER).offset((page - 1) * PER),
      db.select({ n: sql<number>`count(*)` }).from(assignments).where(where),
      rosterOf(school.id, active.id, term),
    ]);
    return (
      <div className="max-w-3xl">
        <PageHeader back={{ href: `/homework?${keep.slice(1)}`, label: "Every class" }} title={active.name} sub={`Homework, ${Number(n.n)} set in ${term.name}`} action={picker} />
        <div className="mb-3"><Filters current={{ subject: sp.subject }} filters={[{ name: "subject", allLabel: "All subjects", options: allSubs.map((s) => ({ value: s.id, label: s.name })) }]} /></div>
        {rows.length ? (
          <RowList>
            {rows.map((r) => (
              <Row key={r.id} href={`/homework/${r.id}`}
                lead={<span className="flex h-10 w-10 flex-col items-center justify-center rounded-lg bg-muted text-[11px] leading-tight text-muted-foreground" data-nums="">
                  <span className="text-[14px] font-semibold text-foreground">{Number(r.dueDate.slice(8, 10))}</span>
                  {new Date(r.dueDate + "T12:00:00Z").toLocaleDateString("en-GB", { month: "short" })}</span>}
                title={r.title} sub={r.subject}
                trailing={cfg.recordSubmissions ? <span className="text-[14px] text-muted-foreground" data-nums="">{Number(r.handed)} of {roster.length}</span> : undefined} />
            ))}
          </RowList>
        ) : <Empty art={sp.subject ? "empty-search" : "empty-homework"} title={sp.subject ? "Nothing in that subject" : "No homework set"} hint={`Nothing was set for ${active.name} in ${term.name}.`} />}
        <Pagination page={page} count={Number(n.n)} perPage={PER} />
      </div>
    );
  }
  const live = term.state === "open";
  const weekStart = mondayOf(today), weekEnd = new Date(Date.parse(weekStart) + 6 * 86400000).toISOString().slice(0, 10);
  const [perClass, rosters, handed] = await Promise.all([
    db.select({ classId: assignments.classId, n: sql<number>`count(*)`, week: sql<number>`count(*) filter (where ${assignments.dueDate} between ${weekStart} and ${weekEnd})`,
      due: sql<number>`count(*) filter (where ${assignments.dueDate} <= ${today})`, last: sql<string>`max(${assignments.dueDate})` })
      .from(assignments).where(and(eq(assignments.schoolId, school.id), inTerm)).groupBy(assignments.classId),
    db.select({ classId: enrollments.classId, n: sql<number>`count(*)` }).from(enrollments)
      .where(and(eq(enrollments.schoolId, school.id), eq(enrollments.yearId, term.yearId))).groupBy(enrollments.classId),
    db.select({ classId: assignments.classId, n: sql<number>`count(*)` }).from(submissions).innerJoin(assignments, eq(assignments.id, submissions.assignmentId))
      .where(and(eq(assignments.schoolId, school.id), inTerm, lte(assignments.dueDate, today))).groupBy(assignments.classId),
  ]);
  const of = new Map(perClass.map((p) => [p.classId, p])), size = new Map(rosters.map((r) => [r.classId, Number(r.n)])), got = new Map(handed.map((h) => [h.classId, Number(h.n)]));
  const shown = clsOrdered.filter((c) => size.get(c.id) || of.has(c.id));
  const quiet = live ? shown.filter((c) => !Number(of.get(c.id)?.week ?? 0)) : [];
  const rateOf = (id: string) => { const e = Number(of.get(id)?.due ?? 0) * (size.get(id) ?? 0); return e ? Math.min(100, Math.round(((got.get(id) ?? 0) / e) * 100)) : null; };
  const expected = perClass.reduce((a, p) => a + Number(p.due) * (size.get(p.classId) ?? 0), 0), received = handed.reduce((a, h) => a + Number(h.n), 0);
  const total = perClass.reduce((a, p) => a + Number(p.n), 0);

  return (
    <div className="max-w-3xl">
      <PageHeader title="Homework" sub="What every class has been set" action={picker} />
      <StatStrip className="mb-5" cols={live ? 4 : 3}>
        <Stat label="Set this term" value={String(total)} />
        {live && <Stat label="Due this week" value={String(perClass.reduce((a, p) => a + Number(p.week), 0))} />}
        {live && <Stat label="Quiet this week" value={String(quiet.length)} hint="classes with none due" tone={quiet.length ? "warning" : "success"} />}
        {cfg.recordSubmissions && <Stat label="Handed in" value={expected ? `${Math.min(100, Math.round((received / expected) * 100))}%` : "—"} />}
      </StatStrip>
      {total === 0 ? (
        <Empty art="empty-homework" title="No homework set" hint={live ? "Teachers set homework from their own Homework page; it all shows here." : `Nothing was set in ${term.name}, ${term.year.name}.`} />
      ) : (
        <RowList>
          {shown.map((c) => {
            const p = of.get(c.id), rate = rateOf(c.id);
            return (
              <Row key={c.id} href={`/homework?c=${c.id}${keep}`} title={c.name}
                sub={p ? <span data-nums="">{Number(p.n)} set{live ? ` · ${Number(p.week) ? `${Number(p.week)} due this week` : "none due this week"}` : ""}</span> : "none set"}
                trailing={cfg.recordSubmissions && rate !== null ? <span className="text-right"><b className={`block text-[15px] ${rate < 70 ? "text-warning" : ""}`} data-nums="">{rate}%</b><span className="text-[12px] text-muted-foreground">handed in</span></span> : undefined} />
            );
          })}
        </RowList>
      )}

      <Card className="mt-6">
        <h2 className="font-semibold">What this school records</h2>
        <p className="mt-1 text-[14px] text-muted-foreground">Teachers set the homework. Choose how much of what comes back is kept.</p>
        <form action={saveHomeworkConfig.bind(null, slug)} className="mt-3 flex flex-wrap items-center gap-4">
          <label className="flex min-h-10 items-center gap-2 text-[14.5px]">
            <input type="checkbox" name="recordSubmissions" defaultChecked={cfg.recordSubmissions} />
            Who handed it in (parents see it)
          </label>
          <label className="flex min-h-10 items-center gap-2 text-[14.5px]">
            <input type="checkbox" name="recordMarks" defaultChecked={cfg.recordMarks} />
            Marks and feedback too
          </label>
          <SubmitButton className={btnCls} pendingText="Saving…">Save</SubmitButton>
        </form>
      </Card>
    </div>
  );
}
