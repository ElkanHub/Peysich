import { HomeStage } from "@/ui/home-stage";
import { SetupGuide } from "./setup-checklist";
import { setupOf } from "@/core/setup";
import { remindScoreTeacher } from "./assessment/remind";
import { fmtDate } from "@/lib/day";
import { DayNumbers, NeedsToday, QuickActions } from "./admin-home";
import { routeModuleMap } from "@/modules/registry";
import { Panel } from "@/ui/panel";
import { schoolToday } from "@/core/clock";
import { getPlan, isSchoolDay, nextTermOf, scoreSheetStatus } from "@/core/term-plan";
import { fmtKey, phaseLine, termPhase, upcoming } from "@/core/term-phase";
import { KeyDates } from "@/ui/key-dates";
import Link from "next/link";
import { and, eq, desc, gte, sql, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  students, classes, subjects, staffNudges, timetableEntries, periodSlots,
  assignments, submissions, announcements, attendanceRecords, feeInvoices,
  scorePublications,
} from "@/db/schema";
import { requireSchool, getCurrentTerm, getTeacherScope } from "@/core/school-context";
import { getStructure } from "@/core/academics";
import { getParentChildren, getStudentSelf } from "@/core/portal";
import { getUnackedAnnouncements } from "@/modules/comms/unacked";
import { Card, Stat, StatStrip, Row, RowList, SectionHead, Spot } from "@/ui/kit";
import { ChildAvatar } from "@/ui/child-avatar";
import { installing } from "@/core/installation";

const ghs = (p: number) => `GHS ${(p / 100).toLocaleString(undefined, { minimumFractionDigits: 2 })}`;

export default async function Dashboard({ params }: { params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const { school, user, modules, grants } = await requireSchool(slug);
  const term = await getCurrentTerm(school.id);
  // where the term stands today decides what each home asks of people
  const today = schoolToday(school);
  const [plan, next, schoolDay] = await Promise.all([
    term ? getPlan(term.id) : [], term ? nextTermOf(school.id, term) : null, isSchoolDay(school.id, today),
  ]);
  const phase = term ? termPhase(term, plan, today) : null;
  const inSession = schoolDay && !!term && term.state === "open" && today >= term.startsAt;
  const lessonDay = inSession
    ? (["mon", "tue", "wed", "thu", "fri"] as const)[new Date(today + "T12:00:00Z").getUTCDay() - 1] : null;

  // homework set for whoever sat in this class before is not theirs
  const thisTerm = gte(assignments.dueDate, term?.startsAt ?? "9999-12-31");

  if (user.role === "parent") {
    const kids = await getParentChildren(school.id, user.id, term?.id);
    const invIds = kids.map((k) => k.invoiceId).filter(Boolean) as string[];
    const dueByInvoice = new Map((invIds.length
      ? await db.select({ id: feeInvoices.id, dueDate: feeInvoices.dueDate }).from(feeInvoices)
          .where(inArray(feeInvoices.id, invIds))
      : []).map((i) => [i.id, i]));
    return (
      <HomeStage school={school} slug={slug} role="parent" name={user.name} family
        line={kids.length === 1 ? `Here is how ${kids[0].firstName} is doing at ${school.name}.` : `Here is how your children are doing at ${school.name}.`}>
        {kids.length === 0 && (
          <div className="rounded-lg bg-kraft px-6 py-7 text-center text-on-kraft shadow-[var(--shadow-sm)]">
            <Spot name="empty-students" size={160} className="mx-auto mb-3 h-24 w-40" />
            <p className="text-[17px] font-semibold">No children linked yet</p>
            <p className="mt-1 text-[14px] opacity-80">Please contact the school office and they will link your children to this account.</p>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {kids.map((k) => {
            const inv = k.invoiceId ? dueByInvoice.get(k.invoiceId) : null;
            const due = inv?.dueDate
              ? new Date(inv.dueDate).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : null;
            const reportTerm = k.reportTermIds.at(-1);
            const pill = "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12.5px] font-semibold";
            return (
              <Card key={k.id} className="p-5">
                <div className="flex items-center gap-4">
                  <ChildAvatar photoUrl={k.photoUrl} initials={`${k.firstName[0]}${k.lastName[0]}`}
                    owing={k.owingPesewas > 0} className="h-16 w-16 text-[18px]" />
                  <div className="min-w-0">
                    <p className="text-[18px] font-semibold leading-tight">{k.firstName} {k.lastName}</p>
                    <p className="text-[15px] text-muted-foreground">{k.className ?? "No class yet"}</p>
                  </div>
                </div>
                {/* the two facts a parent checks, as pills — the same two, in the same place, every day */}
                <p className="mt-4 flex flex-wrap gap-2">
                  <span className={`${pill} ${k.today === "absent" ? "bg-danger-soft text-danger" : k.today ? "bg-success-soft text-success" : "bg-muted text-muted-foreground"}`}>
                    {k.today === "absent" ? "Absent today" : k.today ? "✓ In school today" : k.status === "alumni" ? "Finished school" : k.status !== "active" ? "No longer at the school" : inSession ? "Not marked yet" : "No school today"}
                  </span>
                  <span className={`${pill} ${k.owingPesewas > 0 ? "bg-danger-soft text-danger" : "bg-success-soft text-success"}`} data-nums="">
                    {k.owingPesewas > 0
                      ? <>Owing {ghs(k.owingPesewas)}{due ? ` · due ${due}` : ""}</>
                      : "Fees cleared ✓"}
                  </span>
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-3 empty:hidden">
                  {k.owingPesewas > 0 && (
                    <Link href={`/fees?child=${k.id}`}
                      className="inline-flex h-11 items-center justify-center rounded-full bg-primary px-5 text-[15px] font-semibold text-primary-foreground hover:bg-brand-strong">
                      How to pay
                    </Link>
                  )}
                  {reportTerm && (
                    <Link href={`/students/${k.id}/report/${reportTerm}`}
                      className="inline-flex h-11 items-center justify-center rounded-full border border-border bg-card px-5 text-[15px] font-semibold hover:bg-muted">
                      Report card
                    </Link>
                  )}
                </div>
                <Link href={`/children/${k.id}`} className="-mx-5 -mb-5 mt-4 flex min-h-12 items-center justify-between border-t border-border px-5 text-[15.5px] font-medium text-primary active:bg-muted">
                  Everything about {k.firstName} <span aria-hidden>→</span>
                </Link>
              </Card>
            );
          })}
        </div>
        {term && <KeyDates className="mt-4" rows={upcoming(term, plan.filter((p) => p.kind !== "scores_due"), today, next)} />}
      </HomeStage>
    );
  }

  if (user.role === "student") {
    const me = await getStudentSelf(school.id, user.id);
    if (!me) return <p className="text-sm text-muted-foreground">No student profile linked.</p>;
    const dayKey = lessonDay;
    const [lessonsToday, due, anns, attRows, released, unacked] = await Promise.all([
      dayKey && me.classId
        ? db.select({ startMin: periodSlots.startMin, endMin: periodSlots.endMin, subject: subjects.name })
            .from(timetableEntries)
            .innerJoin(periodSlots, eq(timetableEntries.slotId, periodSlots.id))
            .leftJoin(subjects, eq(timetableEntries.subjectId, subjects.id))
            .where(and(eq(timetableEntries.schoolId, school.id),
              eq(timetableEntries.classId, me.classId), eq(timetableEntries.day, dayKey)))
            .orderBy(periodSlots.startMin)
        : [],
      me.classId
        ? db.select().from(assignments)
            .where(and(eq(assignments.schoolId, school.id), eq(assignments.classId, me.classId), thisTerm))
            .orderBy(desc(assignments.dueDate)).limit(10)
        : [],
      db.select().from(announcements)
        .where(eq(announcements.schoolId, school.id)).orderBy(desc(announcements.createdAt)).limit(3),
      term
        ? db.select({
            att: sql<number>`count(*) filter (where status != 'absent')`,
            abs: sql<number>`count(*) filter (where status = 'absent')`,
          }).from(attendanceRecords)
            .where(and(eq(attendanceRecords.studentId, me.id), eq(attendanceRecords.termId, term.id)))
        : [],
      term
        ? db.select({ id: scorePublications.id }).from(scorePublications)
            .where(and(eq(scorePublications.schoolId, school.id),
              eq(scorePublications.termId, term.id)))
        : [],
      getUnackedAnnouncements(school.id, user.id, "student"),
    ]);
    const subm = due.length
      ? await db.select().from(submissions).where(and(
          eq(submissions.studentId, me.id),
          inArray(submissions.assignmentId, due.map((d) => d.id))))
      : [];
    const submitted = new Set(subm.map((s) => s.assignmentId));
    const todayStr = today;
    const fmt = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    const att = Number(attRows[0]?.att ?? 0), abs = Number(attRows[0]?.abs ?? 0);
    const attPct = att + abs > 0 ? Math.round((att / (att + abs)) * 100) : null;
    const overdue = due.filter((a) => !submitted.has(a.id) && a.dueDate < todayStr).slice(0, 3);
    const pending = due.filter((a) => !submitted.has(a.id) && a.dueDate >= todayStr);
    const nothingWaiting = overdue.length === 0 && pending.length === 0 && unacked.length === 0;

    return (
      <HomeStage school={school} slug={slug} role="student" name={me.firstName} family
        line={nothingWaiting ? "Nothing is waiting for you. Well done." : overdue.length ? `${overdue.length} piece${overdue.length === 1 ? "" : "s"} of homework ${overdue.length === 1 ? "is" : "are"} late.` : "Here is what is waiting for you."}>
        <div className="max-w-3xl">

        {/* what actually needs doing — the reason to open the app daily */}
        <SectionHead title="Do today" className="mt-0" />
        {nothingWaiting ? (
          <p className="mb-5 flex items-center gap-3 rounded-lg bg-success-soft px-4 py-3 text-[15px] font-medium text-success">
            <Spot name="empty-caught-up" size={48} /> All caught up. Nothing is waiting for you.
          </p>
        ) : (
          <RowList className="mb-5">
            {overdue.map((a) => <Row key={a.id} href={`/homework/${a.id}`} title={a.title} sub={<span className="text-danger">Late. It was due {fmtDate(a.dueDate, { weekday: true })}</span>} />)}
            {pending.map((a) => <Row key={a.id} href={`/homework/${a.id}`} title={a.title} sub={a.dueDate === todayStr ? "Due today" : `Due ${fmtDate(a.dueDate, { weekday: true })}`} />)}
            {unacked.length > 0 && <Row href="/comms" title={`Read ${unacked.length} new notice${unacked.length === 1 ? "" : "s"}`} sub={unacked[0].title} />}
          </RowList>
        )}

        <StatStrip cols={3} className="mb-5">
          <Link href="/attendance/register"><Stat label="In school" value={attPct === null ? "—" : `${attPct}%`} hint="this term"
            tone={attPct !== null && attPct < 85 ? "danger" : "default"} /></Link>
          <Link href="/homework"><Stat label="Homework" value={String(overdue.length + pending.length)} hint="to hand in" tone={overdue.length > 0 ? "danger" : "default"} /></Link>
          <Link href="/results"><Stat label="Results" value={released.length ? "See" : "—"} hint={released.length ? "sent this term" : "none sent yet"} /></Link>
        </StatStrip>

        <div className="grid gap-4 sm:grid-cols-2">
          <Card>
            <h2 className="font-semibold">Today&apos;s lessons</h2>
            {lessonsToday.length === 0 && <p className="mt-1 text-sm text-muted-foreground">No lessons scheduled.</p>}
            <ul className="mt-2 space-y-1 text-sm">
              {lessonsToday.map((l, i) => (
                <li key={i} data-nums="">{fmt(l.startMin)}–{fmt(l.endMin)} · <span className="font-medium">{l.subject}</span></li>
              ))}
            </ul>
            <Link href="/timetable" className="mt-3 inline-block text-[14px] font-medium text-primary">Full timetable →</Link>
          </Card>
          {term && <KeyDates rows={upcoming(term, plan.filter((p) => p.kind !== "scores_due"), today, next)} />}
        </div>

        <LatestNotices rows={anns} />
        </div>
      </HomeStage>
    );
  }

  if (user.role === "teacher") {
    // the teacher's morning in one screen: register duty, today's lessons,
    // marking backlog, announcements — plus any admin nudges still live
    const scope = await getTeacherScope(school.id, user.id);
    const dayKey = lessonDay;
    const allCls = await db.select().from(classes).where(eq(classes.schoolId, school.id));
    const clsName = new Map(allCls.map((c) => [c.id, c.name]));
    const homerooms = allCls.filter((c) => scope?.homeroomIds.has(c.id));
    const myClassIds = scope ? [...scope.allClassIds] : [];

    // today's lessons come from the timetable, teacher DERIVED the same way
    // the timetable derives it (allocations / class-teacher mode)
    const S = await getStructure(school.id);
    const myLessons = scope && dayKey
      ? S.entries
          .filter((e) => e.day === dayKey && S.teacherFor(e.classId, e.subjectId, e.teacherId) === scope.staffId)
          .map((e) => {
            const sl = S.slotById.get(e.slotId)!;
            return {
              startMin: sl.startMin, endMin: sl.endMin, classId: e.classId,
              subject: S.subjectById.get(e.subjectId)?.name ?? "",
            };
          })
          .sort((a, b) => a.startMin - b.startMin)
      : [];
    const [markedRows, myAssignments, anns, nudges, filled] = await Promise.all([
      db.select({ classId: attendanceRecords.classId }).from(attendanceRecords)
        .where(and(eq(attendanceRecords.schoolId, school.id), eq(attendanceRecords.date, today))),
      myClassIds.length
        ? db.select().from(assignments)
            .where(and(eq(assignments.schoolId, school.id), inArray(assignments.classId, myClassIds), thisTerm))
            .orderBy(desc(assignments.dueDate)).limit(10)
        : [],
      db.select().from(announcements).where(eq(announcements.schoolId, school.id))
        .orderBy(desc(announcements.createdAt)).limit(3),
      scope
        ? db.select().from(staffNudges)
            .where(and(eq(staffNudges.schoolId, school.id), eq(staffNudges.staffId, scope.staffId)))
            .orderBy(desc(staffNudges.sentAt)).limit(3)
        : [],
      myClassIds.length
        ? db.selectDistinct({ id: students.classId }).from(students)
            .where(and(eq(students.schoolId, school.id), eq(students.status, "active"), inArray(students.classId, myClassIds)))
        : [],
    ]);
    const hasChildren = new Set(filled.map((r) => r.id));
    const marked = new Set(markedRows.map((r) => r.classId));
    // scores are only asked for once exams have started
    const sheetsAsked = !!term && !!scope && ["exams", "closing", "ended"].includes(phase!);
    const mySheets = sheetsAsked ? (await scoreSheetStatus(school.id, term.id)).missing.filter((m) => m.teacherId === scope.staffId) : [];
    const scoresDue = plan.find((p) => p.kind === "scores_due")?.startsOn;
    const unmarkedSubs = myAssignments.length
      ? await db.select({ assignmentId: submissions.assignmentId, n: sql<number>`count(*) filter (where mark is null)` })
          .from(submissions)
          .where(inArray(submissions.assignmentId, myAssignments.map((a) => a.id)))
          .groupBy(submissions.assignmentId)
      : [];
    const toMark = new Map(unmarkedSubs.map((u) => [u.assignmentId, Number(u.n)]));
    const backlog = myAssignments.filter((a) => (toMark.get(a.id) ?? 0) > 0).slice(0, 5);
    const fmt = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    const startOfDay = new Date(); startOfDay.setHours(0, 0, 0, 0);
    // a nudge stays visible only while its register is still unmarked today
    // a register nudge stays visible only while that register is still unmarked
    // today; a scores nudge stays for the day it was sent
    const liveNudges = nudges.filter((n) => n.sentAt >= startOfDay && n.refId
      && (n.kind === "attendance" ? !marked.has(n.refId) : n.kind === "scores"));

    return (
      <HomeStage school={school} slug={slug} role="teacher" name={user.name}
        line={term ? phaseLine(term, plan, today, next, false) : "Your register, scores and homework, in one place."}>
        {!scope && (
          <p className="mb-4 text-sm text-muted-foreground">
            Your login isn&apos;t linked to a staff record yet — ask your admin to check your Staff File.
          </p>
        )}

        {liveNudges.map((n) => (
          <div key={n.id} className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/50 bg-warning-soft px-4 py-2.5 text-sm">
            {n.kind === "scores" ? (
              <>
                <span>📣 <b>{n.sentBy}</b>: the {clsName.get(n.refId!.split(":")[0]) ?? ""} · {S.subjectById.get(n.refId!.split(":")[1] ?? "")?.name ?? ""} scores are still missing.</span>
                <Link href={`/assessment/${n.refId!.replace(":", "/")}`} className="font-medium text-primary">Enter them now →</Link>
              </>
            ) : (
              <>
                <span>📣 <b>{n.sentBy}</b>: the {clsName.get(n.refId!) ?? ""} register for today isn&apos;t marked yet.</span>
                <Link href={`/attendance/${n.refId}`} className="font-medium text-primary">Mark it now →</Link>
              </>
            )}
          </div>
        ))}

        {homerooms.length > 0 && inSession && (
          <>
            <h2 className="mb-2.5 text-[16px] font-semibold">{homerooms.every((c) => marked.has(c.id)) ? "Today's register is in" : "First, the register"}</h2>
            {/* the teacher's one job at 7:30 — the tinted card with the register book */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
              {homerooms.map((c) => (
                <Link key={c.id} href={`/attendance/${c.id}`}
                  className={`relative flex min-h-[96px] flex-col justify-end overflow-hidden rounded-lg p-4 pr-24 shadow-[var(--shadow-sm)] transition-transform hover:-translate-y-0.5 ${
                    marked.has(c.id) ? "bg-success-soft text-success" : "bg-brand-container text-on-brand-container"}`}>
                  <Spot name="spot-register" size={88} className="absolute -right-3 -top-3 opacity-95" />
                                    <span className="relative text-[17px] font-semibold leading-tight">{c.name}</span>
                  <span className="relative mt-0.5 text-[13.5px] font-medium">
                    {marked.has(c.id) ? "Saved ✓" : !hasChildren.has(c.id) ? "No children in this class yet" : "Tap to mark today's register →"}
                  </span>
                </Link>
              ))}
            </div>
          </>
        )}

        {mySheets.length > 0 && (
          <div className="mt-6">
            <SectionHead title="Your scores to finish"
              sub={scoresDue ? today > scoresDue ? `Late: they were due ${fmtKey(scoresDue)}` : `Due ${fmtKey(scoresDue)}` : undefined} />
            <RowList>
              {mySheets.slice(0, 6).map((m) => (
                <Row key={`${m.classId}:${m.subjectId}`} href={`/assessment/${m.classId}/${m.subjectId}`}
                  title={`${clsName.get(m.classId)} · ${S.subjectById.get(m.subjectId)?.name ?? ""}`} sub="Some children have no exam mark yet"
                  trailing={<span className="text-[14px] font-medium text-primary">Enter →</span>} />
              ))}
            </RowList>
            {mySheets.length > 6 && <Link href="/assessment" className="mt-2 inline-block text-[14px] font-medium text-primary">All {mySheets.length} sheets →</Link>}
          </div>
        )}

        <div className="mt-6 grid gap-4 lg:grid-cols-3">
          <Card>
            <h2 className="font-semibold">Today&apos;s lessons</h2>
            {myLessons.length === 0 && <p className="mt-1 text-sm text-muted-foreground">Nothing scheduled for you today.</p>}
            <ul className="mt-2 space-y-1.5 text-sm">
              {myLessons.map((l, i) => (
                <li key={i} className="flex justify-between">
                  <span><span className="font-medium">{clsName.get(l.classId)}</span> · {l.subject}</span>
                  <span className="text-muted-foreground" data-nums="">{fmt(l.startMin)}–{fmt(l.endMin)}</span>
                </li>
              ))}
            </ul>
            <Link href="/timetable" className="mt-3 inline-block text-[14px] font-medium text-primary">Full timetable →</Link>
          </Card>
          {backlog.length > 0 && (
            <Card>
              <h2 className="font-semibold">Homework to mark</h2>
              <ul className="mt-2 divide-y divide-border text-[15px]">
                {backlog.map((a) => (
                  <li key={a.id}>
                    <Link href={`/homework/${a.id}`} className="flex min-h-11 items-center justify-between gap-3">
                      <span className="min-w-0 truncate font-medium">{a.title}</span>
                      <span className="shrink-0 text-[14px] text-muted-foreground" data-nums="">{toMark.get(a.id)} to mark</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {term && <KeyDates rows={upcoming(term, plan, today, next)} />}
        </div>
        <LatestNotices rows={anns} />
      </HomeStage>
    );
  }

  // ── admin (and platform_admin visiting): the 90-second morning check ──
  // the greeting is on screen at once; what needs you, then the numbers, arrive
  // as each is ready, and one failing never takes the other with it
  const setup = await setupOf(school, modules.has("fees"));
  const installation = school.installation === "none" ? "offer" as const : installing(school) ? "arranged" as const : null;
  if (setup.fresh && !grants) {
    // a school that cannot run a day yet gets one thing to do, not a dashboard of zeros
    return (
      <HomeStage school={school} slug={slug} role="admin" name={user.name}
        title={setup.done ? `Good, ${user.name.split(" ")[0]}. Keep going.` : `Welcome, ${user.name.split(" ")[0]}`}
        line={setup.done ? `${school.name} is taking shape. The next step is open below.` : `Let's get ${school.name} ready. Take the steps in order; you can stop and come back at any time.`}>
        <div className="max-w-2xl"><SetupGuide steps={setup.steps} installation={installation} /></div>
      </HomeStage>
    );
  }
  /** a page this person can open: its module is on and the tab was granted */
  const can = (href: string) => {
    const tab = href.split(/[/?#]/)[1] ?? "", needs = routeModuleMap()[tab];
    return (!needs || modules.has(needs)) && (!grants || !tab || grants.tabs.has(tab));
  };
  const at = { school, term, plan, next, today, inSession, can, asked: ["exams", "closing", "ended"].includes(phase ?? "") };
  return (
    <HomeStage school={school} slug={slug} role="admin" name={user.name}
      line={term ? phaseLine(term, plan, today, next) : school.branding.motto || undefined}>
      {term && <Panel what="what needs you today" rows={2} className="mb-5"><NeedsToday {...at} term={term} /></Panel>}
      <QuickActions can={can} />
      <Panel what="today's numbers" rows={6}><DayNumbers {...at} setup={setup.steps} remind={remindScoreTeacher.bind(null, slug, "/")} /></Panel>
    </HomeStage>
  );
}

/** The last few notices, one line each; the whole thing is one tap away. */
function LatestNotices({ rows }: { rows: { id: string; title: string; createdAt: Date }[] }) {
  if (!rows.length) return null;
  return (
    <>
      <SectionHead title="Notices" link={{ href: "/comms", label: "All" }} />
      <RowList>
        {rows.map((a) => <Row key={a.id} href="/comms" title={a.title} sub={fmtDate(a.createdAt, { weekday: true })} />)}
      </RowList>
    </>
  );
}
