import Link from "next/link";
import { cache } from "react";
import { and, asc, desc, eq, gte, sql } from "drizzle-orm";
import { BriefcaseBusiness, CalendarRange, ClipboardCheck, ClipboardList, Megaphone, UserPlus, Users, Wallet, WalletCards, type LucideIcon } from "lucide-react";
import { db } from "@/db";
import { announcements, attendanceRecords, classes, events, feeInvoices, students } from "@/db/schema";
import { getStructure } from "@/core/academics";
import { schoolNow } from "@/core/clock";
import type { Ctx } from "@/core/school-context";
import { needsToday, upcoming, type PlanDate } from "@/core/term-phase";
import { scoreSheetStatus, termFacts } from "@/core/term-plan";
import type { getWorkingTerm, listTerms } from "@/core/terms";
import { SubmitButton } from "@/ui/feedback";
import { KeyDates } from "@/ui/key-dates";
import { Card, Row, RowList, SectionHead, Stat, StatStrip, btnCls } from "@/ui/kit";
import type { SetupStep } from "@/core/setup";
import { fmtDate } from "@/lib/day";

type Working = Awaited<ReturnType<typeof getWorkingTerm>>;
type At = {
  school: Ctx["school"]; term: Working; plan: PlanDate[]; next: Awaited<ReturnType<typeof listTerms>>[number] | null;
  today: string; inSession: boolean; /** pages this person can open */ can: (href: string) => boolean; /** scores are due about now */ asked: boolean;
};

/** Today's registers against the rolls: both halves of Home read it once. */
const registersToday = cache(async (schoolId: string, today: string) => {
  const [allCls, marked, rosters] = await Promise.all([
    db.select().from(classes).where(eq(classes.schoolId, schoolId)),
    db.select({ classId: attendanceRecords.classId, present: sql<number>`count(*) filter (where status != 'absent')`, total: sql<number>`count(*)` })
      .from(attendanceRecords).where(and(eq(attendanceRecords.schoolId, schoolId), eq(attendanceRecords.date, today))).groupBy(attendanceRecords.classId),
    db.select({ classId: students.classId, n: sql<number>`count(*)` }).from(students)
      .where(and(eq(students.schoolId, schoolId), eq(students.status, "active"))).groupBy(students.classId),
  ]);
  const rosterN = new Map(rosters.map((r) => [r.classId, Number(r.n)])), attByClass = new Map(marked.map((a) => [a.classId, a]));
  return { allCls, attToday: marked, rosterN, attByClass, withPupils: allCls.filter((c) => (rosterN.get(c.id) ?? 0) > 0) };
});

/** What needs a decision today, most urgent first. */
export async function NeedsToday({ school, term, plan, next, today, can }: At & { term: NonNullable<Working> }) {
  const { withPupils, attByClass } = await registersToday(school.id, today);
  const needs = needsToday(term, plan, today, await termFacts(school.id, term, today, withPupils.filter((c) => !attByClass.has(c.id)).length), next)
    .filter((n) => can(n.href));
  return (
    <>
      {/* what needs a decision today, most urgent first; each one goes straight to where it is fixed */}
      {needs.length > 0 && (
        <>
          <SectionHead title="Needs you today" className="mt-0" />
          <RowList className="mb-5">
            {needs.map((n, i) => (
              <Row key={n.key} href={n.href}
                lead={<span className="flex h-10 w-10 items-center justify-center rounded-full bg-warning-soft text-[15px] font-bold text-warning" data-nums="">{i + 1}</span>}
                title={n.what} sub={<span className="max-sm:line-clamp-2 max-sm:whitespace-normal">{n.why}</span>}
                trailing={<span className={btnCls + " h-8 px-3 text-[13px] max-sm:hidden"}>{n.go}</span>} />
            ))}
          </RowList>
        </>
      )}

      {needs.length === 0 && (
        <p className="mb-5 rounded-lg bg-success-soft px-4 py-3 text-[15px] font-medium text-success">You are all caught up. Nothing needs you today.</p>
      )}

    </>
  );
}

/** The few things an office does all day, one tap from Home. */
export function QuickActions({ can }: { can: (href: string) => boolean }) {
  const all: [string, string, LucideIcon][] = [
    ["/fees", "Record a payment", Wallet], ["/students?open=new", "Add a student", UserPlus],
    ["/comms?open=sms", "Message parents", Megaphone], ["/reports", "Report cards", ClipboardList],
    ["/staff", "Staff", BriefcaseBusiness], ["/calendar", "Calendar", CalendarRange],
  ];
  return (
    <nav aria-label="Quick actions" className="mb-5 grid grid-cols-4 gap-1 rounded-lg bg-card px-1 py-3 shadow-[var(--shadow-sm)]">
      {all.filter(([href]) => can(href)).slice(0, 4).map(([href, label, Icon]) => (
        <Link key={href} href={href} className="flex flex-col items-center gap-2 rounded-md px-1 py-1 text-center text-[13.5px] font-medium leading-tight hover:bg-muted/60 sm:flex-row sm:justify-center sm:text-[15px]">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-container text-on-brand-container"><Icon size={20} /></span>
          {label}
        </Link>
      ))}
    </nav>
  );
}

export async function DayNumbers({ school, term, plan, next, today, inSession, asked: scoresAsked, can, setup, remind }: At & { setup: SetupStep[]; remind: (f: FormData) => Promise<void> }) {
  const [{ allCls, attToday, rosterN, attByClass, withPupils }, fees, anns, evts, S, { sheets, missing }] = await Promise.all([
    registersToday(school.id, today),
    term ? db.select({ billed: sql<number>`coalesce(sum(total_pesewas),0)`, paid: sql<number>`coalesce(sum(paid_pesewas),0)` }).from(feeInvoices)
      .where(and(eq(feeInvoices.schoolId, school.id), eq(feeInvoices.termId, term.id))) : [{ billed: 0, paid: 0 }],
    db.select().from(announcements).where(eq(announcements.schoolId, school.id)).orderBy(desc(announcements.createdAt)).limit(3),
    db.select().from(events).where(and(eq(events.schoolId, school.id), gte(events.startsAt, schoolNow(school)))).orderBy(asc(events.startsAt)).limit(3),
    getStructure(school.id),
    term ? scoreSheetStatus(school.id, term.id) : { sheets: [], missing: [] },
  ]);
  const active = [...rosterN.values()].reduce((a, b) => a + b, 0);
  const left = setup.filter((s) => !s.done);
  const f = fees[0];
  const markedCount = attToday.length;
  const presentToday = attToday.reduce((a, r) => a + Number(r.present), 0);
  const totalToday = attToday.reduce((a, r) => a + Number(r.total), 0);
  const outstanding = Number(f.billed) - Number(f.paid), billed = Number(f.billed);
  return (
    <>
      <StatStrip className="mb-0">
        <Link href="/attendance"><Stat label="In school today" value={totalToday ? `${Math.round((presentToday / totalToday) * 100)}%` : "—"} icon={<ClipboardCheck size={18} />}
          hint={totalToday ? `${presentToday} of ${totalToday} marked so far` : inSession ? "No register saved yet" : "No school today"}
          tone={totalToday && presentToday / totalToday < 0.85 ? "danger" : "default"} /></Link>
        <Link href="/students"><Stat label="Children" value={active.toLocaleString("en-GB")} icon={<Users size={18} />}
          hint={`in ${allCls.length} class${allCls.length === 1 ? "" : "es"}`} /></Link>
        {can("/fees") && <>
          <Link href="/fees"><Stat label="Collected this term" value={`GHS ${Math.round(Number(f.paid) / 100).toLocaleString("en-GB")}`} icon={<Wallet size={18} />}
            hint={billed > 0 ? `${Math.round((Number(f.paid) / billed) * 100)}% of what was billed` : "No bills made yet"} /></Link>
          <Link href="/fees?tab=ledger"><Stat label="Still owed" value={`GHS ${Math.round(outstanding / 100).toLocaleString("en-GB")}`} icon={<WalletCards size={18} />}
            hint={outstanding > 0 ? "this term's bills" : "Nothing owed"} tone={outstanding > 0 ? "danger" : "default"} /></Link>
        </>}
      </StatStrip>

      {left.length > 0 && can("/settings") && (
        <>
          <SectionHead title="Finish setting up" sub={`${left.length} left`} />
          <RowList>{left.slice(0, 3).map((s) => <Row key={s.key} href={s.href} title={s.label} sub={s.why} />)}</RowList>
        </>
      )}

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        {/* attendance today — every number is a link (doc 10) */}
        <Card className="self-start max-md:hidden lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Attendance today</h2>
            <span className="text-[13px] text-muted-foreground">{inSession ? `${markedCount}/${withPupils.length} classes marked` : "No school today"}</span>
          </div>
          <div className="mt-4 space-y-2.5">
            {allCls.slice(0, 8).map((c) => {
              const a = attByClass.get(c.id);
              const total = rosterN.get(c.id) ?? 0;
              const pct = a && Number(a.total) ? Math.round((Number(a.present) / Number(a.total)) * 100) : null;
              return (
                <Link key={c.id} href={`/attendance/${c.id}`} className="group flex items-center gap-3">
                  <span className="w-24 shrink-0 truncate text-[14px] font-medium group-hover:text-primary">{c.name}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                    {pct !== null && (
                      <span className="block h-full rounded-full bg-primary/80 transition-all"
                        style={{ width: `${pct}%` }} />
                    )}
                  </span>
                  <span data-nums="" className="w-28 shrink-0 whitespace-nowrap text-right text-[13px] text-muted-foreground">
                    {pct !== null ? `${pct}% · ${a!.present}/${a!.total}` : inSession && total ? `${total} · not marked` : `${total}`}
                  </span>
                </Link>
              );
            })}
          </div>
          {allCls.length > 8 && (
            <Link href="/attendance" className="mt-3 inline-block text-[14px] font-medium text-primary">
              All {allCls.length} classes →
            </Link>
          )}
        </Card>

        <div className="space-y-4">
          {term && <KeyDates rows={upcoming(term, plan, today, next)} edit={term.state !== "closed" || !!next} />}
          {term && scoresAsked && sheets.length > 0 && (
            <Card className="max-md:hidden">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-semibold">Scores still missing</h2>
                <span className="text-[14px] text-muted-foreground" data-nums="">{missing.length} of {sheets.length} sheets</span>
              </div>
              {missing.length === 0 && <p className="mt-1 text-[14px] text-success">Every sheet is complete ✓</p>}
              <ul className="mt-2 space-y-2">
                {missing.slice(0, 5).map((x) => {
                  const teacher = S.staffById.get(S.teacherFor(x.classId, x.subjectId) ?? "");
                  return (
                    <li key={`${x.classId}:${x.subjectId}`} className="flex items-center justify-between gap-2 text-[14px]">
                      <Link href={`/assessment/${x.classId}/${x.subjectId}`} className="min-w-0 truncate font-medium text-primary hover:underline">
                        {S.classById.get(x.classId)?.name} · {S.subjectById.get(x.subjectId)?.name}
                      </Link>
                      <form action={remind} className="shrink-0">
                        <input type="hidden" name="classId" value={x.classId} />
                        <input type="hidden" name="subjectId" value={x.subjectId} />
                        <SubmitButton pendingText="Sending…" title={teacher ? `Text ${teacher.name}` : "No teacher allocated"}
                          className="rounded-full border border-border px-3 py-1 text-[13px] font-medium hover:bg-muted">
                          Remind the teacher
                        </SubmitButton>
                      </form>
                    </li>
                  );
                })}
              </ul>
              {missing.length > 5 && (
                <Link href="/assessment/matrix" className="mt-3 inline-block text-[14px] font-medium text-primary">
                  All {missing.length} missing sheets →
                </Link>
              )}
            </Card>
          )}
          {anns.length + evts.length > 0 && (
            <Card>
              <h2 className="font-semibold">Notices and events</h2>
              <ul className="mt-2.5 space-y-2 text-[14.5px]">
                {[...evts.map((e) => ({ id: e.id, title: e.title, on: e.startsAt, href: "/calendar" })), ...anns.map((a) => ({ id: a.id, title: a.title, on: a.createdAt, href: "/comms" }))].slice(0, 5).map((x) => (
                  <li key={x.id}><Link href={x.href} className="flex justify-between gap-3">
                    <span className="min-w-0 truncate font-medium">{x.title}</span><span className="shrink-0 text-muted-foreground" data-nums="">{fmtDate(x.on)}</span></Link></li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
