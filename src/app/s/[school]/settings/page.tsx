import { nextYearDates, nextYearName } from "@/core/year";
import { TestDateCard } from "./test-date-card";
import { schoolToday, testDateOf } from "@/core/clock";
import { fmtDate } from "@/lib/day";
import { eq, and, sql } from "drizzle-orm";
import { ChevronDown } from "lucide-react";
import { db } from "@/db";
import {
  academicYears, terms, levels, classes, subjects, staff, gradingSchemes, rooms,
  students, enrollments, teachingAssignments, assessments,
} from "@/db/schema";
import { requireSchool } from "@/core/school-context";
import { termWeeks, getSchoolHours } from "@/core/calendar";
import { LEVEL_TEMPLATE } from "@/lib/levels";
import { createYear, setupLevels, addClass, saveBranding } from "../actions";
import { addRoom, deleteRoom, setClassRoom } from "../actions-rooms";
import {
  addSubject, renameSubject, deleteSubject, addLevel, updateLevel, deleteLevel,
  renameClass, deleteClass, updateRoom,
} from "./structure-actions";
import { updateTermDates, saveSchoolHours } from "./calendar-actions";
import { reopenTermAction } from "../term-actions";
import { termState } from "@/core/terms";
import { updateMemberGrants, revokeTeamMember } from "./team-actions";
import { AddTeamMember, AccessPicker } from "./team";
import { presetOf } from "./preset-of";
import { adminAccess, user as userTable } from "@/db/schema";
import { TAB_KEYS, FEE_ACTION_LABELS, ACCESS_PRESETS, type FeeActionKey } from "@/core/access-const";
import Link from "next/link";
import { Field, PageHeader, Badge, Row, RowList, inputCls, btnCls, btnGhostCls } from "@/ui/kit";
import { SubmitButton } from "@/ui/feedback";
import { GradingEditor } from "./grading";
import { LogoUploader } from "./logo";
import { DocImageUploader } from "./doc-sign";
import { SchoolColorPicker } from "./color-picker";
import { saveDocSignPeople, clearDocImage } from "./docsign-actions";
import { getDocSignConfig } from "@/core/doc-sign";
import { r2Enabled, presignDownload } from "@/lib/r2";

const ERR: Record<string, string> = {
  subjinuse: "That subject is in use — expand its row, review what will be removed, and tick the confirmation to delete it.",
  levelhasclasses: "That level still has classes under it — remove or move the classes first.",
  levelhasfees: "That level has fee items attached — remove them under Fees first.",
  classinuse: "That class holds students or enrolment history and cannot be removed — history backs report cards and certificates. Move the students and it stays as an empty record, or rename it instead.",
  termdates: "A term has to end after it starts — please check the two dates.",
  termoverlap: "Those dates sit on top of another term in the same year — terms can't overlap.",
  hours: "Closing time has to come after opening time.",
  selfgrant: "You can't change your own access — ask another full admin.",
  lastadmin: "That would leave the school with no full admin — promote someone else first.",
};

/** Preschool / Primary / JHS grouping for the GES ladder; customs follow
 *  their preschool flag. */
function groupOf(l: { code: string; preschool: boolean }) {
  if (/^(creche|nursery|kg)/.test(l.code)) return "Preschool";
  if (/^b[1-6]$/.test(l.code)) return "Primary";
  if (/^b[7-9]$/.test(l.code)) return "Junior High";
  return l.preschool ? "Preschool" : "Other";
}
const ROOM_KINDS = [["classroom", "Classroom"], ["science_lab", "Science lab"], ["ict_lab", "ICT lab"],
  ["library", "Library"], ["hall", "Hall"], ["office", "Office"], ["other", "Other"]] as const;

/** One section, on a screen of its own. */
function Section({ id, at, children }: { id: string; at: string; children: React.ReactNode }) {
  if (id !== at) return null;
  return <div className="rounded-xl bg-card p-4 shadow-[var(--shadow-md)] sm:p-5">{children}</div>;
}

/** Every setting, in the words a person would look for. `tab` keeps older links working. */
const INDEX: { group: string; tab: string; rows: [key: string, title: string, sub: string, href?: string][] }[] = [
  { group: "The school year", tab: "academics", rows: [
    ["calendar", "Term dates", "When each term starts and ends"],
    ["plan", "Term plan", "Mid-term break, exams, when scores are due", "/calendar/plan"],
    ["hours", "School hours", "When the day starts and closes"],
    ["yearend", "Close the year", "Move every class up at the end of the year", "/settings/promotion"],
  ] },
  { group: "Classes and lessons", tab: "academics", rows: [
    ["classes", "Classes", "Add, rename, and give each a room"],
    ["subjects", "Subjects", "What the school teaches"],
    ["teaching", "Who teaches what", "Class teachers and subject teachers", "/staff/allocations"],
    ["day", "The school day", "Periods, breaks and subjects for each section", "/settings/timetable"],
    ["rooms", "Rooms", "Classrooms, labs and halls"],
  ] },
  { group: "Marks", tab: "academics", rows: [
    ["tests", "Tests and exams", "Which tests count, and how much", "/settings/assessment"],
    ["grades", "Grades", "The grade and remark each score earns"],
  ] },
  { group: "How the school looks", tab: "school", rows: [
    ["identity", "Crest, colour and contacts", "On every report card, bill and receipt"],
    ["signatures", "Signatures and stamp", "Signed once, printed on every paper"],
  ] },
  { group: "People", tab: "team", rows: [
    ["people", "Who helps run the school", "Logins for a cashier, bursar or secretary"],
  ] },
];
const TITLES = new Map(INDEX.flatMap((g) => g.rows).map((r) => [r[0], r]));

/** A new school year: name and two dates, already filled in with the usual Ghana
 *  year (or the one after the last), so most schools only check and tap. */
function NewYear({ slug, today, first, last }: { slug: string; today: string; first?: boolean; last?: { name: string; startsAt: string; endsAt: string } }) {
  const y = Number(today.slice(0, 4)) - (today.slice(5) > "07-30" ? 0 : 1);
  const s = last ? { ...nextYearDates([last])[0], name: nextYearName(last.name, last.startsAt) } : { name: `${y}/${y + 1}`, startsAt: `${y}-09-08`, endsAt: `${y + 1}-07-30` };
  return (
    <form action={createYear.bind(null, slug)} className="mt-2 grid grid-cols-2 gap-3">
      {first && <p className="col-span-2 text-[15px]">When does your school year begin and end? We have filled in the usual dates. Change what is different.</p>}
      <div className="col-span-2 sm:col-span-1"><Field label="School year"><input name="name" defaultValue={s.name} required className={inputCls} /></Field></div>
      <span className="max-sm:hidden" />
      <Field label="First day"><input name="startsAt" type="date" defaultValue={s.startsAt} required className={inputCls} /></Field>
      <Field label="Last day"><input name="endsAt" type="date" defaultValue={s.endsAt} required className={inputCls} /></Field>
      <div className="col-span-2">
        <SubmitButton className={btnCls + " w-full sm:w-auto"} pendingText="Making the terms…">{first ? "Save and make the three terms" : "Add this year"}</SubmitButton>
        <p className="mt-2 text-[14px] text-muted-foreground">Three terms are made, with holidays between them. You can change every date afterwards.</p>
      </div>
    </form>
  );
}

/** A small button inside a settings row: a thumb can still hit it. */
const mini = "inline-flex min-h-10 items-center justify-center rounded-md border border-border bg-card px-3 text-[14px] font-medium hover:bg-muted";
const miniDanger = "inline-flex min-h-10 items-center px-2 text-[14px] font-medium text-danger underline-offset-2 hover:underline";
const more = "flex min-h-13 cursor-pointer select-none items-center justify-between gap-3 py-2 [&::-webkit-details-marker]:hidden";

export default async function Settings({ params, searchParams }: {
  params: Promise<{ school: string }>;
  searchParams: Promise<{ err?: string; tab?: string; s?: string }>;
}) {
  const { school: slug } = await params;
  const { err, tab, s } = await searchParams;
  const { school, user, modules } = await requireSchool(slug, ["admin"]);
  // a link from before each section had its own screen, or an error that names no section
  const at = s && (TITLES.has(s) || s === "test-date") ? s : tab === "team" ? "people" : err === "hours" ? "hours" : err?.startsWith("term") ? "calendar"
    : err?.startsWith("subj") ? "subjects" : err?.startsWith("level") || err?.startsWith("class") ? "classes" : null;
  if (!at) {
    const testing = testDateOf(school);
    return (
      <div className="max-w-3xl">
        <PageHeader title="School settings" sub="Pick what you want to change." />
        {school.isTest && (
          <RowList className="mb-6"><Row href="/settings?s=test-date" title="Test date" sub={testing ? `The school stands on ${fmtDate(testing, { weekday: true, year: true })}` : "Off. The app follows the real date"} /></RowList>
        )}
        {INDEX.map((g) => (
          <section key={g.group} className="mb-6">
            <h2 className="mb-2 px-1 text-[14px] font-medium text-muted-foreground">{g.group}</h2>
            <RowList>{g.rows.filter(([key]) => (key !== "day" || modules.has("timetable")) && (key !== "tests" || modules.has("assessment"))).map(([key, title, sub, href]) => <Row key={key} href={href ?? `/settings?s=${key}`} title={title} sub={sub} />)}</RowList>
          </section>
        ))}
      </div>
    );
  }
  const [teamUsers, teamGrants] = await Promise.all([
    db.select({ id: userTable.id, name: userTable.name, email: userTable.email, username: userTable.username })
      .from(userTable).where(and(eq(userTable.schoolId, school.id), eq(userTable.role, "admin"))),
    db.select().from(adminAccess).where(eq(adminAccess.schoolId, school.id)),
  ]);
  const grantOf = new Map(teamGrants.map((g) => {
    let tabs: string[] = []; let fees: Partial<Record<FeeActionKey, boolean>> = {};
    try { tabs = JSON.parse(g.tabs); } catch { /* empty */ }
    try { fees = JSON.parse(g.feeActions); } catch { /* none */ }
    return [g.userId, { tabs, fees }];
  }));
  const [yrs, tms, lvs, cls, subs, tchs, rms, kidCounts, enrolCounts, allocCounts, sheetCounts] = await Promise.all([
    db.select().from(academicYears).where(eq(academicYears.schoolId, school.id)),
    db.select().from(terms).where(eq(terms.schoolId, school.id)),
    db.select().from(levels).where(eq(levels.schoolId, school.id)).orderBy(levels.sortOrder),
    db.select().from(classes).where(eq(classes.schoolId, school.id)),
    db.select().from(subjects).where(eq(subjects.schoolId, school.id)).orderBy(subjects.name),
    db.select().from(staff).where(eq(staff.schoolId, school.id)),
    db.select().from(rooms).where(eq(rooms.schoolId, school.id)).orderBy(rooms.name),
    db.select({ classId: students.classId, n: sql<number>`count(*)` }).from(students)
      .where(and(eq(students.schoolId, school.id), eq(students.status, "active")))
      .groupBy(students.classId),
    db.select({ classId: enrollments.classId, n: sql<number>`count(*)` }).from(enrollments)
      .where(eq(enrollments.schoolId, school.id)).groupBy(enrollments.classId),
    db.select({ subjectId: teachingAssignments.subjectId, n: sql<number>`count(*)` })
      .from(teachingAssignments).where(eq(teachingAssignments.schoolId, school.id))
      .groupBy(teachingAssignments.subjectId),
    db.select({ subjectId: assessments.subjectId, n: sql<number>`count(*)` })
      .from(assessments).where(eq(assessments.schoolId, school.id))
      .groupBy(assessments.subjectId),
  ]);
  const [scheme] = await db.select().from(gradingSchemes).where(eq(gradingSchemes.schoolId, school.id));
  const hours = getSchoolHours(school.settings);
  const b = school.branding;
  const logoUrl = b.logoUrl && r2Enabled ? await presignDownload(b.logoUrl) : null;
  const ds = getDocSignConfig(school.settings);
  const sign = async (key: string | null) =>
    key && r2Enabled ? await presignDownload(key).catch(() => null) : null;
  const [headSigUrl, adminSigUrl, stampUrl] = await Promise.all([
    sign(ds.headSigKey), sign(ds.adminSigKey), sign(ds.stampKey),
  ]);
  const kidsOf = new Map(kidCounts.map((c) => [c.classId, Number(c.n)]));
  const enrolsOf = new Map(enrolCounts.map((c) => [c.classId, Number(c.n)]));
  const allocsOf = new Map(allocCounts.map((c) => [c.subjectId, Number(c.n)]));
  const sheetsOf = new Map(sheetCounts.map((c) => [c.subjectId, Number(c.n)]));
  const usedCodes = new Set(lvs.map((l) => l.code));
  const templateLeft = LEVEL_TEMPLATE.filter(([code]) => !usedCodes.has(code));
  const groups = ["Preschool", "Primary", "Junior High", "Other"]
    .map((g) => ({ g, ls: lvs.filter((l) => groupOf(l) === g) }))
    .filter(({ ls }) => ls.length > 0);
  const today = schoolToday(school);
  const yearsSorted = [...yrs].sort((a, c) => c.startsAt.localeCompare(a.startsAt));

  return (
    <div className="max-w-3xl space-y-3">
      <PageHeader title={at === "test-date" ? "Test date" : TITLES.get(at)![1]} sub={at === "test-date" ? undefined : `${TITLES.get(at)![2]}.`} back={{ href: "/settings", label: "School settings" }} />

      {err && ERR[err] && (
        <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{ERR[err]}</p>
      )}

      {at === "test-date" && school.isTest && <TestDateCard slug={slug} school={school} />}
      {/* ── 1 · academic calendar ── */}
      <Section id="calendar" at={at}>
        {yearsSorted.map((y) => (
          // years that are over fold away: ten years on, this list is still short
          <details key={y.id} className="mb-3" open={tms.some((t) => t.yearId === y.id && termState(t, today) !== "closed")}>
            <summary className="flex min-h-10 cursor-pointer items-center text-[15px] font-medium">{y.name}
              {y.isCurrent && <span className="ml-2 text-[13px] font-normal text-success">current year</span>}
            </summary>
            <div className="mt-2 space-y-2">
              {tms.filter((t) => t.yearId === y.id)
                .sort((a, c) => a.startsAt.localeCompare(c.startsAt))
                .map((t) => {
                  const weeks = termWeeks(t).length;
                  const status = termState(t, today);
                  return (
                    <form key={t.id} action={updateTermDates.bind(null, slug, t.id)}
                      className="grid grid-cols-2 items-end gap-2 rounded-lg border border-border px-3 py-2.5 sm:flex sm:flex-wrap">
                      <span className="col-span-2 flex items-center gap-2 text-sm font-medium sm:w-auto sm:pb-2">
                        {t.name}
                        <span className="sm:hidden">
                          {status === "open" && <Badge tone="success">open</Badge>}
                          {status === "ended" && <Badge tone="warning">ended</Badge>}
                          {status === "closed" && <Badge tone="default">closed</Badge>}
                          {status === "upcoming" && <Badge tone="brand">upcoming</Badge>}
                        </span>
                      </span>
                      <Field label="First day">
                        <input name="startsAt" type="date" defaultValue={t.startsAt} required className={inputCls} />
                      </Field>
                      <Field label="Last day">
                        <input name="endsAt" type="date" defaultValue={t.endsAt} required className={inputCls} />
                      </Field>
                      <span className="text-[13px] text-muted-foreground sm:pb-2.5" data-nums="">{weeks} weeks</span>
                      <span className="hidden sm:block sm:pb-2">
                        {status === "open" && <Badge tone="success">open</Badge>}
                        {status === "ended" && <Badge tone="warning">ended · close it from Home</Badge>}
                        {status === "closed" && <Badge tone="default">closed · in Archives</Badge>}
                        {status === "upcoming" && <Badge tone="brand">upcoming</Badge>}
                      </span>
                      {status !== "closed" && <SubmitButton className={btnGhostCls + " justify-self-end sm:ml-auto"} pendingText="Saving…">Save dates</SubmitButton>}
                    </form>
                  );
                })}
            </div>
          </details>
        ))}
        {tms.filter((t) => termState(t, today) === "closed").length > 0 && (
          <details className="mb-4 rounded-lg border border-border px-3 py-2.5">
            <summary className="cursor-pointer text-[14px] font-medium">Reopen a closed term for a correction</summary>
            <p className="mt-1 text-[13px] text-muted-foreground">A reopened term leaves Archives until it is closed again. Every reopen is recorded with your name and the reason.</p>
            {tms.filter((t) => termState(t, today) === "closed").sort((a, c) => c.startsAt.localeCompare(a.startsAt)).map((t) => (
              <form key={t.id} action={reopenTermAction.bind(null, slug, t.id)} className="mt-2 flex flex-wrap items-end gap-2">
                <span className="basis-full text-sm font-medium sm:w-36 sm:basis-auto sm:pb-2">{t.name} · {yrs.find((y) => y.id === t.yearId)?.name}</span>
                <div className="min-w-0 flex-1 sm:flex-none"><Field label="Why"><input name="reason" required placeholder="a mark on one report card" className={inputCls + " sm:w-64"} /></Field></div>
                <SubmitButton className={btnGhostCls} pendingText="Reopening…">Reopen</SubmitButton>
              </form>
            ))}
          </details>
        )}
        {yrs.length > 0 && <>
          <p className="mb-4 text-[14.5px] text-muted-foreground">
            A term <b>opens by itself on its first day</b>. After its last day you have three weeks for corrections, then you <b>close it from Home</b>.
          </p>
        </>}
        {yrs.length === 0
          ? <NewYear slug={slug} today={today} first />
          : <details className="border-t border-border pt-3"><summary className="flex min-h-10 cursor-pointer items-center text-[15px] font-medium text-primary">Add another year</summary><NewYear slug={slug} today={today} last={yearsSorted[0]} /></details>}
      </Section>


      {/* ── 2 · school hours ── */}
      <Section id="hours" at={at}>
        <form action={saveSchoolHours.bind(null, slug)} className="flex flex-wrap items-end gap-3">
          <Field label="Doors open"><input name="open" type="time" defaultValue={hours.open} required className={inputCls} /></Field>
          <Field label="School closes"><input name="close" type="time" defaultValue={hours.close} required className={inputCls} /></Field>
          <SubmitButton className={btnCls} pendingText="Saving…">Save hours</SubmitButton>
        </form>
        <p className="mt-2 text-[13.5px] text-muted-foreground">
          School days are Monday to Friday — weekends never count in attendance or any student records.
          Mark holidays on the <a href="/calendar" className="font-medium text-primary">Calendar</a>.
        </p>
      </Section>


      {/* ── team & access ── */}
      <Section id="people" at={at}>
        <ul className="mb-5 space-y-3">
          {teamUsers.map((m) => {
            const g = grantOf.get(m.id);
            const self = m.id === user.id;
            const preset = presetOf(g);
            const presetLabel = preset === "full" ? "Full access" : preset === "custom" ? "Custom access"
              : (ACCESS_PRESETS[preset]?.label ?? preset);
            return (
              <li key={m.id} className="rounded-lg border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium">{m.name}{self && <span className="ml-1.5 text-[13px] font-normal text-muted-foreground">(you)</span>}</p>
                    <p className="truncate text-[13px] text-muted-foreground">{m.username ?? m.email}</p>
                  </div>
                  <span className="text-right text-[14px]">
                    <Badge tone={preset === "full" ? "success" : "default"}>{presetLabel}</Badge>
                    {preset === "custom" && g && (
                      <span className="mt-1 block max-w-[260px] text-[13px] text-muted-foreground">
                        {g.tabs.map((t) => TAB_KEYS.find((x) => x.key === t)?.label ?? t).join(" · ") || "no sections yet"}
                        {Object.values(g.fees).some(Boolean) && <span className="text-primary"> · money: {
                          (Object.keys(g.fees) as FeeActionKey[]).filter((k) => g.fees[k])
                            .map((k) => FEE_ACTION_LABELS[k].split(" (")[0].toLowerCase()).join(", ")}</span>}
                      </span>
                    )}
                  </span>
                </div>
                {!self && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-[14px] font-medium text-primary">Change access…</summary>
                    <form action={updateMemberGrants.bind(null, slug, m.id)} className="mt-2 rounded-md bg-muted/40 p-3">
                      <AccessPicker initial={preset} grant={g} />
                      <div className="mt-3 flex items-center justify-between">
                        <SubmitButton className={btnCls} pendingText="Saving…">Save access</SubmitButton>
                        <SubmitButton formAction={revokeTeamMember.bind(null, slug, m.id)}
                          className="text-[14px] font-medium text-danger underline-offset-2 hover:underline"
                          pendingText="Removing…">
                          Remove this login
                        </SubmitButton>
                      </div>
                    </form>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
        <div className="border-t border-border pt-4">
          <p className="mb-3 text-[15px] font-semibold">Add a person</p>
          <AddTeamMember slug={slug} />
        </div>
      </Section>


      {/* ── 3 · structure: levels & classes ── */}
      <Section id="classes" at={at}>
        {lvs.length === 0 ? (
          <form action={setupLevels.bind(null, slug)}>
            <p className="text-[15px]">Untick what your school does not have. You get one class for each, and the usual subjects. A second class (Basic 1 B) can be added after.</p>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {LEVEL_TEMPLATE.map(([code, name]) => (
                <label key={code} className="flex min-h-11 items-center gap-2.5 rounded-md border border-border px-3 text-[15px] has-checked:border-primary/40 has-checked:bg-brand-soft">
                  <input type="checkbox" name={`lv_${code}`} defaultChecked className="h-4 w-4 accent-[var(--brand)]" /> {name}
                </label>
              ))}
            </div>
            <SubmitButton className={btnCls + " mt-4 w-full sm:w-auto"} pendingText="Making the classes…">Save my classes</SubmitButton>
          </form>
        ) : (
          <div className="space-y-6">
            {groups.map(({ g, ls }) => (
              <div key={g}>
                <h2 className="text-[14px] font-medium text-muted-foreground">{g}</h2>
                <div className="divide-y divide-border">
                  {ls.flatMap((l) => cls.filter((c) => c.levelId === l.id).sort((a, b) => a.name.localeCompare(b.name)).map((c) => {
                    const kids = kidsOf.get(c.id) ?? 0, removable = kids === 0 && !(enrolsOf.get(c.id) ?? 0);
                    return (
                      <details key={c.id} className="group">
                        <summary className={more}>
                          <span className="min-w-0"><span className="block text-[15.5px] font-medium">{c.name}</span>
                            <span className="block truncate text-[13.5px] text-muted-foreground" data-nums="">{kids} {kids === 1 ? "child" : "children"} · {tchs.find((t) => t.id === c.classTeacherId)?.name ?? "no class teacher"}{c.roomId ? ` · ${rms.find((r) => r.id === c.roomId)?.name ?? ""}` : ""}</span></span>
                          <ChevronDown size={16} className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                        </summary>
                        <div className="space-y-3 pb-4">
                          <form action={renameClass.bind(null, slug, c.id)} className="flex items-end gap-2">
                            <div className="min-w-0 flex-1"><Field label="Class name"><input name="name" defaultValue={c.name} required className={inputCls} /></Field></div>
                            <SubmitButton className={mini} pendingText="Saving…">Rename</SubmitButton>
                          </form>
                          {rms.length > 0 && (
                            <form action={setClassRoom.bind(null, slug, c.id)} className="flex items-end gap-2">
                              <div className="min-w-0 flex-1"><Field label="Room"><select name="roomId" defaultValue={c.roomId ?? ""} className={inputCls}>
                                <option value="">No room</option>{rms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                              </select></Field></div>
                              <SubmitButton className={mini} pendingText="Saving…">Save</SubmitButton>
                            </form>
                          )}
                          <p className="flex flex-wrap items-center gap-x-4 text-[14px]">
                            <Link href={`/students?classId=${c.id}`} className="inline-flex min-h-10 items-center font-medium text-primary">See the children</Link>
                            <Link href="/staff/allocations" className="inline-flex min-h-10 items-center font-medium text-primary">Choose its teacher</Link>
                          </p>
                          {removable
                            ? <form action={deleteClass.bind(null, slug, c.id)}><SubmitButton className={miniDanger + " -ml-2"} pendingText="Removing…">Remove this class</SubmitButton></form>
                            : <p className="text-[13.5px] text-muted-foreground">It has children or past records, so it cannot be removed.</p>}
                        </div>
                      </details>
                    );
                  }))}
                </div>
              </div>
            ))}
            <form action={addClass.bind(null, slug)} className="grid grid-cols-2 gap-3 border-t border-border pt-4">
              <p className="col-span-2 text-[15px] font-semibold">Add a class</p>
              <Field label="Level"><select name="levelId" required className={inputCls}>{lvs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
              <Field label="Class name"><input name="name" placeholder={`${lvs[0].name} B`} required className={inputCls} /></Field>
              <SubmitButton className={btnCls + " col-span-2 sm:justify-self-start"} pendingText="Adding…">Add class</SubmitButton>
            </form>
            <details className="group border-t border-border pt-1">
              <summary className={more}><span><span className="block text-[15px] font-medium">Levels</span><span className="block text-[13.5px] text-muted-foreground">Rename a level, or add one of your own</span></span>
                <ChevronDown size={16} className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180" /></summary>
              <ul className="space-y-4 pb-5 pt-1">
                {lvs.map((l) => (
                  <li key={l.id}>
                    <form action={updateLevel.bind(null, slug, l.id)} className="flex flex-wrap items-center gap-2">
                      <input name="name" defaultValue={l.name} aria-label="Level name" className={inputCls + " min-w-0 flex-1 sm:w-48 sm:flex-none"} />
                      <SubmitButton className={mini} pendingText="…">Save</SubmitButton>
                      <label className="flex min-h-10 basis-full items-center gap-2 text-[14px] text-muted-foreground sm:basis-auto"><input type="checkbox" name="preschool" defaultChecked={l.preschool} /> Report card shows skills, not marks</label>
                    </form>
                    {!cls.some((c) => c.levelId === l.id) && <form action={deleteLevel.bind(null, slug, l.id)}><SubmitButton className={miniDanger + " -ml-2"} pendingText="Removing…">Remove {l.name}</SubmitButton></form>}
                  </li>
                ))}
              </ul>
            <form action={addLevel.bind(null, slug)} className="grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-4">
              <Field label="New level name">
                <input name="name" required list="level-suggestions" placeholder="Basic 7 (B7)" className={inputCls} />
                <datalist id="level-suggestions">
                  {templateLeft.map(([code, name]) => <option key={code} value={name} />)}
                </datalist>
              </Field>
              <Field label="Comes after">
                <select name="afterId" className={inputCls}>
                  <option value="">At the top</option>
                  {lvs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
              </Field>
              <Field label="Report card">
                <label className="flex h-10 items-center gap-2 text-sm">
                  <input type="checkbox" name="preschool" /> Skills, not marks
                </label>
              </Field>
              <div className="flex items-end">
                <SubmitButton className={btnGhostCls + " w-full"}>Add level</SubmitButton>
              </div>
            </form>
            </details>
          </div>
        )}
      </Section>


      {/* ── 4 · subjects ── */}
      <Section id="subjects" at={at}>
        <div className="divide-y divide-border">
          {subs.map((sub) => {
            const allocs = allocsOf.get(sub.id) ?? 0, sheets = sheetsOf.get(sub.id) ?? 0;
            return (
              <details key={sub.id} className="group">
                <summary className={more}>
                  <span className="text-[15.5px] font-medium">{sub.name}</span>
                  <ChevronDown size={16} className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                </summary>
                <div className="space-y-2 pb-4">
                  <form action={renameSubject.bind(null, slug, sub.id)} className="flex items-end gap-2">
                    <div className="min-w-0 flex-1"><Field label="Subject name"><input name="name" defaultValue={sub.name} required className={inputCls} /></Field></div>
                    <SubmitButton className={mini} pendingText="Saving…">Rename</SubmitButton>
                  </form>
                  <form action={deleteSubject.bind(null, slug, sub.id)} className="text-[14px]">
                    {allocs + sheets > 0 && (
                      <label className="flex items-start gap-2 rounded-md bg-danger-soft px-3 py-2.5">
                        <input type="checkbox" name="confirm" className="mt-1" />
                        <span>Also delete {[allocs ? `${allocs} teacher allocation${allocs > 1 ? "s" : ""}` : "", sheets ? `${sheets} score sheet${sheets > 1 ? "s" : ""} with their marks` : ""].filter(Boolean).join(" and ")}. Report cards already sent keep the subject.</span>
                      </label>
                    )}
                    <SubmitButton className={miniDanger + " -ml-2"} pendingText="Removing…">Remove {sub.name}</SubmitButton>
                  </form>
                </div>
              </details>
            );
          })}
        </div>
        <form action={addSubject.bind(null, slug)} className="mt-3 flex items-end gap-2 border-t border-border pt-3">
          <div className="min-w-0 flex-1 sm:flex-none"><Field label="New subject"><input name="name" required placeholder="French" className={inputCls} /></Field></div>
          <SubmitButton className={btnGhostCls}>Add subject</SubmitButton>
        </form>
        <p className="mt-3">
          <a href="/staff/allocations" className="text-[14px] font-medium text-primary">
            Choose who teaches each subject →
          </a>
        </p>
      </Section>


      {/* ── 7 · rooms ── */}
      <Section id="rooms" at={at}>
        {rms.length > 0 && (
          <ul className="divide-y divide-border">
            {rms.map((r) => (
              <li key={r.id}><details className="group"><summary className={more}>
                <span className="min-w-0"><span className="block text-[15.5px] font-medium">{r.name}</span><span className="block truncate text-[13.5px] text-muted-foreground">{[ROOM_KINDS.find(([v]) => v === r.kind)?.[1], r.capacity ? `${r.capacity} seats` : "", r.notes].filter(Boolean).join(" · ")}</span></span>
                <ChevronDown size={16} className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180" /></summary>
                <form action={updateRoom.bind(null, slug, r.id)}
                  className="grid grid-cols-1 items-end gap-2 sm:grid-cols-5">
                  <Field label="Name"><input name="name" defaultValue={r.name} className={inputCls} /></Field>
                  <Field label="Type">
                    <select name="kind" defaultValue={r.kind} className={inputCls}>
                      {ROOM_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </Field>
                  <Field label="Seats"><input name="capacity" type="number" min={1} defaultValue={r.capacity ?? ""} className={inputCls} /></Field>
                  <Field label="Amenities / notes"><input name="notes" defaultValue={r.notes ?? ""} placeholder="Projector, 20 PCs" className={inputCls} /></Field>
                  <div className="flex gap-1.5">
                    <SubmitButton className={btnGhostCls + " flex-1"} pendingText="Saving…">Save</SubmitButton>
                  </div>
                </form>
                <form action={deleteRoom.bind(null, slug, r.id)} className="mt-1 text-right">
                  <SubmitButton className="text-[12.5px] text-danger underline-offset-2 hover:underline">Remove room</SubmitButton>
                </form>
              </details></li>
            ))}
          </ul>
        )}
        <form action={addRoom.bind(null, slug)} className="mt-4 grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-4">
          <Field label="Room name"><input name="name" required placeholder="Science Lab" className={inputCls} /></Field>
          <Field label="Type">
            <select name="kind" className={inputCls}>
              {ROOM_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
          <Field label="Seats"><input name="capacity" type="number" min={1} placeholder="35" className={inputCls} /></Field>
          <Field label="Amenities / notes"><input name="notes" placeholder="Block B, upstairs" className={inputCls} /></Field>
          <SubmitButton className={btnGhostCls + " sm:col-span-4"}>Add room</SubmitButton>
        </form>
      </Section>


      {/* ── 6 · how marks become grades (tests & weights + the grade bands) ── */}
      <Section id="grades" at={at}>
        <GradingEditor slug={slug}
          caWeight={scheme?.caWeight ?? 50} examWeight={scheme?.examWeight ?? 50}
          bands={scheme?.bands ?? [
            { min: 80, grade: "1", remark: "Excellent" }, { min: 70, grade: "2", remark: "Very Good" },
            { min: 60, grade: "3", remark: "Good" }, { min: 55, grade: "4", remark: "Credit" },
            { min: 50, grade: "5", remark: "Average" }, { min: 40, grade: "6", remark: "Below Average" },
            { min: 35, grade: "7", remark: "Pass" }, { min: 30, grade: "8", remark: "Weak Pass" },
            { min: 0, grade: "9", remark: "Fail" }]} />
      </Section>


      {/* ── 9 · branding ── */}
      <Section id="identity" at={at}>
        <form action={saveBranding.bind(null, slug)} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Motto"><input name="motto" defaultValue={b.motto} className={inputCls} /></Field>
          <Field label="School colour (reports, letters & receipts)">
            <SchoolColorPicker defaultValue={b.primaryColor || "#5E1D3E"} />
            <p className="mt-1 text-[12px] text-muted-foreground">
              Pick any colour your school wears — the seeds beside it are ready-made shortcuts.
              A darker colour prints best; status colours never change.
            </p>
          </Field>
          <Field label="Address"><input name="address" defaultValue={b.address} className={inputCls} /></Field>
          <Field label="Phone"><input name="phone" defaultValue={b.phone} className={inputCls} /></Field>
          <Field label="Email"><input name="email" defaultValue={b.email} className={inputCls} /></Field>
          <Field label="Head's WhatsApp number (SchoolSpec writes here about the plan)"><input name="ownerPhone" type="tel" defaultValue={school.ownerPhone ?? ""} className={inputCls} /></Field>
          <SubmitButton className={btnCls + " sm:col-span-2"} pendingText="Saving…">Save branding</SubmitButton>
        </form>
        <div className="mt-4"><LogoUploader slug={slug} enabled={r2Enabled} currentUrl={logoUrl} /></div>
      </Section>


      {/* ── 10 · signatures & stamp ── */}
      <Section id="signatures" at={at}>
        <form action={saveDocSignPeople.bind(null, slug)} className="grid gap-3 sm:grid-cols-2">
          <Field label="Head teacher (from Staff)">
            <select name="headStaffId" defaultValue={ds.headStaffId ?? ""} className={inputCls}>
              <option value="">— not assigned yet —</option>
              {tchs.filter((t) => t.status === "active").map((t) => (
                <option key={t.id} value={t.id}>{t.name}{t.designation ? ` — ${t.designation}` : ""}</option>
              ))}
            </select>
          </Field>
          <Field label="Main admin's name (signs when no head teacher yet)">
            <input name="adminName" defaultValue={ds.adminName} placeholder={user.name ?? ""} className={inputCls} />
          </Field>
          <SubmitButton className={btnCls + " sm:col-span-2 sm:justify-self-start"} pendingText="Saving…">
            Save people
          </SubmitButton>
        </form>
        <p className="mt-3 rounded-md bg-muted/50 px-3 py-2 text-[13px] text-muted-foreground">
          Papers carry the <b>head teacher&apos;s</b> signature. Until it is collected, the{" "}
          <b>main admin&apos;s</b> signature signs in its place — so documents always go out ready,
          printed or digital. A dark-ink signature on white paper, photographed straight on
          (or a transparent PNG), prints best.
        </p>
        <div className="mt-4 grid gap-5 border-t border-border pt-4 sm:grid-cols-3">
          {([
            ["headSigKey", "Head teacher's signature", "shown on papers once collected", headSigUrl, false],
            ["adminSigKey", "Main admin's signature", "stands in until the head teacher's arrives", adminSigUrl, false],
            ["stampKey", "School stamp", "stamped beside the signature", stampUrl, true],
          ] as const).map(([slot, label, hint, url, isStamp]) => (
            <div key={slot}>
              <DocImageUploader slug={slug} slot={slot} label={label} hint={hint}
                enabled={r2Enabled} currentUrl={url} stamp={isStamp} />
              {url && (
                <form action={clearDocImage.bind(null, slug, slot)} className="mt-1">
                  <SubmitButton className="text-[12.5px] text-danger underline-offset-2 hover:underline"
                    pendingText="Removing…">Remove</SubmitButton>
                </form>
              )}
            </div>
          ))}
        </div>
        <p className="mt-3 text-[13px] text-muted-foreground">
          {ds.headSigKey
            ? "The head teacher's signature is on papers now."
            : ds.adminSigKey
              ? "No head-teacher signature yet — the main admin's signature is standing in on all papers."
              : "No signature collected yet — papers show a blank signing line until one is uploaded."}
        </p>
      </Section>


    </div>
  );
}
