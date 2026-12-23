import Link from "next/link";
import { cache } from "react";
import { and, asc, desc, eq, gte, sql } from "drizzle-orm";
import { CircleAlert, ClipboardCheck, Upload, Users, Wallet, WalletCards } from "lucide-react";
import { db } from "@/db";
import { announcements, attendanceRecords, classes, events, feeInvoices, feeItems, staff, students } from "@/db/schema";
import { getStructure } from "@/core/academics";
import { schoolNow } from "@/core/clock";
import { installing } from "@/core/installation";
import type { Ctx } from "@/core/school-context";
import { needsToday, upcoming, type PlanDate } from "@/core/term-phase";
import { scoreSheetStatus, termFacts } from "@/core/term-plan";
import type { getWorkingTerm, listTerms } from "@/core/terms";
import { SubmitButton } from "@/ui/feedback";
import { KeyDates } from "@/ui/key-dates";
import { Card, Row, RowList, SectionHead, Stat, StatStrip, Tile, btnCls } from "@/ui/kit";
import { SetupChecklist } from "./setup-checklist";

type Working = Awaited<ReturnType<typeof getWorkingTerm>>;
type At = {
  school: Ctx["school"]; term: Working; plan: PlanDate[]; next: Awaited<ReturnType<typeof listTerms>>[number] | null;
  today: string; inSession: boolean; /** scores are due about now */ asked: boolean;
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
export async function NeedsToday({ school, term, plan, next, today }: At & { term: NonNullable<Working> }) {
  const { withPupils, attByClass } = await registersToday(school.id, today);
  const needs = needsToday(term, plan, today, await termFacts(school.id, term, today, withPupils.filter((c) => !attByClass.has(c.id)).length), next);
  return (
    <>
      {/* what needs a decision today, most urgent first; each one goes straight to where it is fixed */}
      {needs.length > 0 && (
        <>
          <SectionHead title={<span className="flex items-center gap-2"><CircleAlert size={17} className="text-warning" /> Needs you today</span>}
            sub={`${needs.length} thing${needs.length === 1 ? "" : "s"}`} className="mt-1" />
          <RowList className="mb-5">
            {needs.map((n, i) => (
              <Row key={n.key} href={n.href}
                lead={<span className="flex h-10 w-10 items-center justify-center rounded-full bg-warning-soft text-[15px] font-bold text-warning" data-nums="">{i + 1}</span>}
                title={n.what} sub={n.why}
                trailing={<span className={btnCls + " h-8 px-3 text-[13px] max-sm:hidden"}>{n.go}</span>} />
            ))}
          </RowList>
        </>
      )}

      {needs.length === 0 && (
        <p className="mb-5 rounded-lg bg-success-soft px-4 py-3 text-[15px] font-medium text-success">Nothing needs you today ✓</p>
      )}

    </>
  );
}

export async function DayNumbers({ school, term, plan, next, today, inSession, asked: scoresAsked, remind }: At & { remind: (f: FormData) => Promise<void> }) {
  const [{ allCls, attToday, rosterN, attByClass, withPupils }, fees, anns, evts, S, [feeItemCount], [invitedTeachers], { sheets, missing }] = await Promise.all([
    registersToday(school.id, today),
    term ? db.select({ billed: sql<number>`coalesce(sum(total_pesewas),0)`, paid: sql<number>`coalesce(sum(paid_pesewas),0)` }).from(feeInvoices)
      .where(and(eq(feeInvoices.schoolId, school.id), eq(feeInvoices.termId, term.id))) : [{ billed: 0, paid: 0 }],
    db.select().from(announcements).where(eq(announcements.schoolId, school.id)).orderBy(desc(announcements.createdAt)).limit(3),
    db.select().from(events).where(and(eq(events.schoolId, school.id), gte(events.startsAt, schoolNow(school)))).orderBy(asc(events.startsAt)).limit(3),
    getStructure(school.id),
    db.select({ n: sql<number>`count(*)` }).from(feeItems).where(eq(feeItems.schoolId, school.id)),
    db.select({ n: sql<number>`count(*)` }).from(staff).where(and(eq(staff.schoolId, school.id), sql`${staff.userId} is not null`)),
    term ? scoreSheetStatus(school.id, term.id) : { sheets: [], missing: [] },
  ]);
  const active = [...rosterN.values()].reduce((a, b) => a + b, 0);
  const docSign = (school.settings as { docSign?: { headSigKey?: string; adminSigKey?: string } }).docSign ?? {};
  const setupItems = [
    { key: "classes", label: "Create your classes", href: "/settings", done: allCls.length > 0 },
    { key: "students", label: "Add your first students", href: "/students", done: active > 0 },
    { key: "colour", label: "Pick your school colour", href: "/settings?tab=school", done: !!school.branding.primaryColor },
    { key: "signature", label: "Collect the head teacher's signature", href: "/settings?tab=school", done: !!(docSign.headSigKey || docSign.adminSigKey) },
    { key: "fees", label: "Enter this term's fees", href: "/fees/setup", done: Number(feeItemCount.n) > 0 },
    { key: "teachers", label: "Invite your teachers", href: "/staff", done: Number(invitedTeachers.n) > 0 },
  // installed and trained by SchoolSpec: we did these, so they are done
  ].map((i) => ({ ...i, done: i.done || school.installation === "done" }));
  const f = fees[0];
  const markedCount = attToday.length;
  const presentToday = attToday.reduce((a, r) => a + Number(r.present), 0);
  const totalToday = attToday.reduce((a, r) => a + Number(r.total), 0);
  const outstanding = Number(f.billed) - Number(f.paid), billed = Number(f.billed);
  return (
    <>
      <SetupChecklist schoolName={school.name} items={setupItems}
        installation={school.installation === "none" ? "offer" : installing(school) ? "arranged" : null} />

      <StatStrip className="mb-0">
        <Stat label="Active students" value={String(active)} icon={<Users size={18} />}
          hint={`in ${allCls.length} class${allCls.length === 1 ? "" : "es"}`} />
        <Stat label="Present today" value={totalToday ? `${presentToday}/${totalToday}` : "—"} icon={<ClipboardCheck size={18} />}
          hint={totalToday ? `${Math.round((presentToday / totalToday) * 100)}% of those marked are in school` : inSession ? "No register saved yet today" : "No school today"}
          tone={totalToday && presentToday / totalToday < 0.85 ? "danger" : "default"} />
        <Stat label="Collected this term" value={`GHS ${Math.round(Number(f.paid) / 100).toLocaleString("en-GB")}`} tone="success" icon={<Wallet size={18} />}
          hint={billed > 0 ? `${Math.round((Number(f.paid) / billed) * 100)}% of what was billed` : "No bills created yet"} />
        <Stat label="Outstanding" value={`GHS ${Math.round(outstanding / 100).toLocaleString("en-GB")}`} icon={<WalletCards size={18} />}
          hint={outstanding > 0 ? `${Math.round((outstanding / billed) * 100)}% still to collect` : "Nothing owed"}
          tone={outstanding > 0 ? "danger" : "success"} />
      </StatStrip>

      {/* quick actions: big, coloured, with the art — where the eye lands */}
      <SectionHead title="Quick actions" className="mt-5" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Tile href="/students/new" label="Add a student" hint="Admission in two minutes" spot="spot-add-student" tone="brand" />
        <Tile href="/attendance" label="Mark attendance" hint={inSession ? `${markedCount} of ${withPupils.length} registers in` : "No school today"} spot="spot-register" tone="success" />
        <Tile href="/comms" label="Message parents" hint="Notice or SMS" spot="spot-megaphone" tone="warning" />
        <Tile href="/fees" label="Take a payment" hint="Cash, MoMo or bank" spot="spot-receipt" tone="soft" />
        <Tile href="/assessment/matrix" label="Check scores" hint={!missing.length ? "Every sheet is in" : scoresAsked ? `${missing.length} sheet${missing.length === 1 ? "" : "s"} missing` : "Class tests and exams"} spot="spot-report-card" tone="danger" className="max-sm:col-span-2" />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        {/* attendance today — every number is a link (doc 10) */}
        <Card className="lg:col-span-2">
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
            <Card>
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
          <Card>
            <h2 className="flex items-center gap-2 font-semibold"><Upload size={15} className="text-muted-foreground" /> More to do</h2>
            <div className="mt-3 grid gap-2">
              {[["/students/import", "Import students from a sheet"], ["/staff", "Add a teacher"],
                ["/billing", "Messaging balance and plan"]].map(([href, label]) => (
                <Link key={href} href={href}
                  className="rounded-md border border-border px-3 py-2 text-[14px] font-medium transition-colors hover:border-border-strong hover:bg-muted">
                  {label}
                </Link>
              ))}
            </div>
          </Card>
          <Card>
            <h2 className="font-semibold">Latest</h2>
            <ul className="mt-2.5 space-y-2 text-[14px]">
              {anns.map((a) => (
                <li key={a.id} className="text-muted-foreground">
                  <span className="font-medium text-foreground">{a.title}</span> · {a.createdAt.toISOString().slice(5, 10)}
                </li>
              ))}
              {evts.map((e) => (
                <li key={e.id} className="text-muted-foreground">
                  📅 <span className="font-medium text-foreground">{e.title}</span> · {e.startsAt.toISOString().slice(5, 10)}
                </li>
              ))}
              {anns.length + evts.length === 0 && <li className="text-muted-foreground">Nothing yet.</li>}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
