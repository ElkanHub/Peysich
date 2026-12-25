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
import { addRoom, deleteRoom } from "../actions-rooms";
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
import { ACCESS_PRESETS, type FeeActionKey } from "@/core/access-const";
import Link from "next/link";
import { Badge, Empty, Field, PageHeader, Row, RowList, inputCls, btnGhostCls } from "@/ui/kit";
import { Sheet, SheetForm, SheetRemove } from "@/ui/sheet";
import { ConfirmButton } from "@/ui/confirm";
import { Facts } from "@/ui/person";
import { GradingEditor } from "./grading";
import { LogoUploader } from "./logo";
import { DocImageUploader } from "./doc-sign";
import { SchoolColorPicker } from "./color-picker";
import { saveDocSignPeople, clearDocImage } from "./docsign-actions";
import { getDocSignConfig } from "@/core/doc-sign";
import { r2Enabled, presignDownload } from "@/lib/r2";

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
function NewYear({ slug, today, last }: { slug: string; today: string; last?: { name: string; startsAt: string; endsAt: string } }) {
  const y = Number(today.slice(0, 4)) - (today.slice(5) > "07-30" ? 0 : 1);
  const s = last ? { ...nextYearDates([last])[0], name: nextYearName(last.name, last.startsAt) } : { name: `${y}/${y + 1}`, startsAt: `${y}-09-08`, endsAt: `${y + 1}-07-30` };
  return (
    <SheetForm action={createYear.bind(null, slug)} save={last ? "Add this year" : "Save"} pending="Making the terms…">
      <p className="text-[15px]">We have filled in the usual dates. Change what is different. Three terms are made, with holidays between them, and you can change every date afterwards.</p>
      <Field label="School year"><input name="name" defaultValue={s.name} required className={inputCls} /></Field>
      <Field label="First day"><input name="startsAt" type="date" defaultValue={s.startsAt} required className={inputCls} /></Field>
      <Field label="Last day"><input name="endsAt" type="date" defaultValue={s.endsAt} required className={inputCls} /></Field>
    </SheetForm>
  );
}

const box = "rounded-lg bg-card p-4 shadow-[var(--shadow-md)] sm:p-5";
const tick = "flex min-h-11 items-center gap-2.5 text-[15.5px]";

export default async function Settings({ params, searchParams }: {
  params: Promise<{ school: string }>;
  searchParams: Promise<{ tab?: string; s?: string }>;
}) {
  const { school: slug } = await params;
  const { tab, s } = await searchParams;
  const { school, user, modules } = await requireSchool(slug, ["admin"]);
  const at = s && (TITLES.has(s) || s === "test-date") ? s : tab === "team" ? "people" : null;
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
  const bands = [...(scheme?.bands ?? [
    { min: 80, grade: "1", remark: "Excellent" }, { min: 70, grade: "2", remark: "Very Good" },
    { min: 60, grade: "3", remark: "Good" }, { min: 55, grade: "4", remark: "Credit" },
    { min: 50, grade: "5", remark: "Average" }, { min: 40, grade: "6", remark: "Below Average" },
    { min: 35, grade: "7", remark: "Pass" }, { min: 30, grade: "8", remark: "Weak Pass" },
    { min: 0, grade: "9", remark: "Fail" }])].sort((x, y) => y.min - x.min);
  const today = schoolToday(school);
  const yearsSorted = [...yrs].sort((a, c) => c.startsAt.localeCompare(a.startsAt));

  const levelSuggest = <datalist id="level-suggestions">{templateLeft.map(([code, name]) => <option key={code} value={name} />)}</datalist>;
  const roomFields = (r?: typeof rms[number]) => <>
    <Field label="Name"><input name="name" required defaultValue={r?.name} placeholder="Science lab" className={inputCls} /></Field>
    <Field label="Kind"><select name="kind" defaultValue={r?.kind} className={inputCls}>{ROOM_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
    <Field label="Seats" optional><input name="capacity" type="number" min={1} defaultValue={r?.capacity ?? ""} className={inputCls + " !w-28"} /></Field>
    <Field label="What is in it, or where it is" optional><input name="notes" defaultValue={r?.notes ?? ""} placeholder="Block B, upstairs. Projector" className={inputCls} /></Field>
  </>;
  // the one button of each screen, always at the top right
  const actions: Record<string, React.ReactNode> = {
    calendar: (
      <Sheet id="year" label={yrs.length ? "Add another year" : "Set your school year"} title={yrs.length ? "Add another year" : "When does your school year begin and end?"}>
        <NewYear slug={slug} today={today} last={yearsSorted[0]} />
      </Sheet>
    ),
    hours: (
      <Sheet id="hours" label="Change the hours" title="School hours">
        <SheetForm action={saveSchoolHours.bind(null, slug)} save="Save">
          <Field label="Doors open"><input name="open" type="time" defaultValue={hours.open} required className={inputCls} /></Field>
          <Field label="School closes"><input name="close" type="time" defaultValue={hours.close} required className={inputCls} /></Field>
        </SheetForm>
      </Sheet>
    ),
    people: <Sheet id="new" hold label="Add a person" title="Add a person" sub="A cashier, bursar or secretary who helps run the school."><AddTeamMember slug={slug} /></Sheet>,
    classes: lvs.length ? (
      <Sheet id="new" label="Add a class" title="Add a class">
        <SheetForm action={addClass.bind(null, slug)} save="Add class" pending="Adding…">
          <Field label="Level"><select name="levelId" required className={inputCls}>{lvs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
          <Field label="Class name"><input name="name" placeholder={`${lvs[0].name} B`} required className={inputCls} /></Field>
        </SheetForm>
      </Sheet>
    ) : (
      <Sheet id="levels" label="Choose your classes" title="Which classes do you have?" sub="Untick what your school does not have.">
        <SheetForm action={setupLevels.bind(null, slug)} save="Save my classes" pending="Making the classes…">
          <div className="grid grid-cols-2 gap-2">
            {LEVEL_TEMPLATE.map(([code, name]) => (
              <label key={code} className="flex min-h-11 items-center gap-2.5 rounded-md border border-border px-3 text-[15px] has-checked:border-primary/40 has-checked:bg-brand-soft">
                <input type="checkbox" name={`lv_${code}`} defaultChecked className="h-4 w-4 accent-[var(--brand)]" /> {name}
              </label>
            ))}
          </div>
          <p className="text-[14.5px] text-muted-foreground">You get one class for each, and the usual subjects. A second class, like Basic 1 B, can be added after.</p>
        </SheetForm>
      </Sheet>
    ),
    subjects: (
      <Sheet id="new" label="Add a subject" title="Add a subject">
        <SheetForm action={addSubject.bind(null, slug)} save="Add subject" pending="Adding…">
          <Field label="Name"><input name="name" required placeholder="French" className={inputCls} /></Field>
        </SheetForm>
      </Sheet>
    ),
    rooms: (
      <Sheet id="new" label="Add a room" title="Add a room">
        <SheetForm action={addRoom.bind(null, slug)} save="Add room" pending="Adding…">{roomFields()}</SheetForm>
      </Sheet>
    ),
    grades: <Sheet id="edit" hold wide label="Change the grades" title="Change the grades"><GradingEditor slug={slug} caWeight={scheme?.caWeight ?? 50} bands={bands} /></Sheet>,
    identity: (
      <Sheet id="edit" label="Change" title="Colour and contacts" sub="Printed on every report card, bill and receipt.">
        <SheetForm action={saveBranding.bind(null, slug)} save="Save">
          <Field label="School colour"><SchoolColorPicker defaultValue={b.primaryColor || "#5E1D3E"} /></Field>
          <p className="-mt-2 text-[14px] text-muted-foreground">A darker colour prints best.</p>
          <Field label="Motto"><input name="motto" defaultValue={b.motto} className={inputCls} /></Field>
          <Field label="Address"><input name="address" defaultValue={b.address} className={inputCls} /></Field>
          <Field label="Phone"><input name="phone" type="tel" defaultValue={b.phone} className={inputCls} /></Field>
          <Field label="Email"><input name="email" type="email" defaultValue={b.email} className={inputCls} /></Field>
          <Field label="Head's WhatsApp number"><input name="ownerPhone" type="tel" defaultValue={school.ownerPhone ?? ""} className={inputCls} /></Field>
          <p className="-mt-2 text-[14px] text-muted-foreground">SchoolSpec writes here about your plan. Parents never see it.</p>
        </SheetForm>
      </Sheet>
    ),
    signatures: (
      <Sheet id="people" label="Who signs" title="Who signs">
        <SheetForm action={saveDocSignPeople.bind(null, slug)} save="Save">
          <Field label="Head teacher">
            <select name="headStaffId" defaultValue={ds.headStaffId ?? ""} className={inputCls}>
              <option value="">Not chosen yet</option>
              {tchs.filter((t) => t.status === "active").map((t) => <option key={t.id} value={t.id}>{t.name}{t.designation ? `, ${t.designation}` : ""}</option>)}
            </select>
          </Field>
          <Field label="Main admin's name"><input name="adminName" defaultValue={ds.adminName} placeholder={user.name ?? ""} className={inputCls} /></Field>
          <p className="-mt-2 text-[14px] text-muted-foreground">Signs in place of the head teacher until theirs is added.</p>
        </SheetForm>
      </Sheet>
    ),
  };
  const STATE = { open: ["success", "Running"], ended: ["warning", "Ended, close it from Home"], closed: ["default", "Closed"], upcoming: ["brand", "Coming"] } as const;

  return (
    <div className="max-w-3xl space-y-3">
      <PageHeader title={at === "test-date" ? "Test date" : TITLES.get(at)![1]} sub={at === "test-date" ? undefined : `${TITLES.get(at)![2]}.`} action={actions[at]} />

      {at === "test-date" && school.isTest && <TestDateCard slug={slug} school={school} />}

      {at === "calendar" && <>
        {yrs.length === 0 && <Empty state="welcome" title="No school year yet" hint="Registers, scores and bills all follow the term. Give the first and last day of the year and the three terms are made for you." />}
        {yearsSorted.map((y) => (
          // years that are over fold away: ten years on, this list is still short
          <details key={y.id} className="group" open={tms.some((t) => t.yearId === y.id && termState(t, today) !== "closed")}>
            <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-1 text-[16px] font-semibold [&::-webkit-details-marker]:hidden">
              <span data-nums="">{y.name}{y.isCurrent && <span className="ml-2 text-[14px] font-normal text-muted-foreground">this year</span>}</span>
              <ChevronDown size={16} className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
            </summary>
            <RowList>
              {tms.filter((t) => t.yearId === y.id).sort((a, c) => a.startsAt.localeCompare(c.startsAt)).map((t) => {
                const st = termState(t, today), closed = st === "closed";
                return (
                  <Sheet key={t.id} id={`term-${t.id}`} look="row" rowTitle={t.name} rowSub={`${fmtDate(t.startsAt)} to ${fmtDate(t.endsAt)}, ${termWeeks(t).length} weeks`}
                    rowEnd={<Badge tone={STATE[st][0]}>{st === "ended" ? "Ended" : STATE[st][1]}</Badge>} title={`${t.name}, ${y.name}`} sub={STATE[st][1]}>
                    {closed ? (
                      <SheetForm action={reopenTermAction.bind(null, slug, t.id)} save="Reopen it" pending="Reopening…">
                        <p className="text-[15px]">Reopen this term only to correct something. It leaves Archives until it is closed again, and your name and the reason are written down.</p>
                        <Field label="Why?"><input name="reason" required placeholder="A mark on one report card" className={inputCls} /></Field>
                      </SheetForm>
                    ) : (
                      <SheetForm action={updateTermDates.bind(null, slug, t.id)} save="Save dates">
                        <Field label="First day"><input name="startsAt" type="date" defaultValue={t.startsAt} required className={inputCls} /></Field>
                        <Field label="Last day"><input name="endsAt" type="date" defaultValue={t.endsAt} required className={inputCls} /></Field>
                      </SheetForm>
                    )}
                  </Sheet>
                );
              })}
            </RowList>
          </details>
        ))}
        {yrs.length > 0 && (
          <p className="px-1 pt-2 text-[14.5px] text-muted-foreground">
            A term opens by itself on its first day. After its last day you have three weeks for corrections, then you close it from Home.
          </p>
        )}
      </>}

      {at === "hours" && <>
        <RowList><Row title="Doors open" trailing={<b className="text-[16px]" data-nums="">{hours.open}</b>} /><Row title="School closes" trailing={<b className="text-[16px]" data-nums="">{hours.close}</b>} /></RowList>
        <p className="px-1 text-[14.5px] text-muted-foreground">School days are Monday to Friday. Mark holidays on the <Link href="/calendar" className="font-medium text-primary">Calendar</Link>.</p>
      </>}

      {at === "people" && (
        <RowList>
          {teamUsers.map((m) => {
            const g = grantOf.get(m.id), preset = presetOf(g);
            const label = preset === "full" ? "Full access" : preset === "custom" ? "Chosen by hand" : (ACCESS_PRESETS[preset]?.label ?? preset);
            if (m.id === user.id) return <Row key={m.id} title={<>{m.name} <span className="font-normal text-muted-foreground">(you)</span></>} sub={m.username ?? m.email} trailing={<span className="text-[14px] text-muted-foreground">{label}</span>} />;
            return (
              <Sheet key={m.id} id={`person-${m.id}`} look="row" rowTitle={m.name} rowSub={m.username ?? m.email} rowEnd={<span className="text-muted-foreground">{label}</span>} title={m.name} sub={`Signs in as ${m.username ?? m.email}`}>
                <SheetForm action={updateMemberGrants.bind(null, slug, m.id)} save="Save access">
                  <AccessPicker initial={preset} grant={g} />
                </SheetForm>
                <SheetRemove action={revokeTeamMember.bind(null, slug, m.id)} label="Remove this login" title={`Remove ${m.name}'s login?`} body="They can no longer sign in. What they recorded stays." />
              </Sheet>
            );
          })}
        </RowList>
      )}

      {at === "classes" && (lvs.length === 0
        ? <Empty state="welcome" title="No classes yet" hint="Tick the ones you have, from Creche to JHS 3. The usual subjects are added for you." />
        : <>
          {groups.map(({ g, ls }) => (
            <section key={g}>
              <h2 className="mb-2 px-1 pt-2 text-[14px] font-medium text-muted-foreground">{g}</h2>
              <RowList>
                {ls.flatMap((l) => cls.filter((c) => c.levelId === l.id).sort((a, b) => a.name.localeCompare(b.name)).map((c) => {
                  const kids = kidsOf.get(c.id) ?? 0, removable = kids === 0 && !(enrolsOf.get(c.id) ?? 0);
                  return (
                    <Sheet key={c.id} id={`class-${c.id}`} look="row" rowTitle={c.name} title={c.name}
                      rowSub={`${kids} ${kids === 1 ? "child" : "children"}, ${tchs.find((t) => t.id === c.classTeacherId)?.name ?? "no class teacher"}${c.roomId ? `, ${rms.find((r) => r.id === c.roomId)?.name ?? ""}` : ""}`}>
                      <p className="flex flex-wrap gap-2">
                        <Link href={`/students?classId=${c.id}`} className={btnGhostCls}>See the children</Link>
                        <Link href="/staff/allocations" className={btnGhostCls}>Choose its teacher</Link>
                      </p>
                      <SheetForm action={renameClass.bind(null, slug, c.id)} save="Save">
                        <Field label="Class name"><input name="name" defaultValue={c.name} required className={inputCls} /></Field>
                        {rms.length > 0 && (
                          <Field label="Room"><select name="roomId" defaultValue={c.roomId ?? ""} className={inputCls}>
                            <option value="">No room</option>{rms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                          </select></Field>
                        )}
                        {removable
                          ? <SheetRemove action={deleteClass.bind(null, slug, c.id)} label="Remove this class" title={`Remove ${c.name}?`} body="It has no children and no records, so nothing else is lost." />
                          : <p className="text-[14px] text-muted-foreground">It has children or past records, so it cannot be removed.</p>}
                      </SheetForm>
                    </Sheet>
                  );
                }))}
              </RowList>
            </section>
          ))}
          <section>
            <div className="mb-2 flex items-center justify-between gap-3 px-1 pt-4">
              <h2 className="text-[14px] font-medium text-muted-foreground">Levels</h2>
              <Sheet id="level" look="link" label="Add a level" title="Add a level">
                <SheetForm action={addLevel.bind(null, slug)} save="Add level" pending="Adding…">
                  <Field label="Name"><input name="name" required list="level-suggestions" placeholder="Basic 7 (B7)" className={inputCls} /></Field>
                  <Field label="Comes after">
                    <select name="afterId" defaultValue={lvs.at(-1)?.id} className={inputCls}>{lvs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
                  </Field>
                  <label className={tick}><input type="checkbox" name="preschool" /> The report card shows skills, not marks</label>
                </SheetForm>
              </Sheet>
            </div>
            <RowList>
              {lvs.map((l) => (
                <Sheet key={l.id} id={`level-${l.id}`} look="row" rowTitle={l.name} rowSub={l.preschool ? "Report card shows skills" : "Report card shows marks"} title={l.name}>
                  <SheetForm action={updateLevel.bind(null, slug, l.id)} save="Save">
                    <Field label="Name"><input name="name" required defaultValue={l.name} className={inputCls} /></Field>
                    <label className={tick}><input type="checkbox" name="preschool" defaultChecked={l.preschool} /> The report card shows skills, not marks</label>
                    {!cls.some((c) => c.levelId === l.id) && <SheetRemove action={deleteLevel.bind(null, slug, l.id)} label="Remove this level" title={`Remove ${l.name}?`} body="No class uses it." />}
                  </SheetForm>
                </Sheet>
              ))}
            </RowList>
            {levelSuggest}
          </section>
        </>)}

      {at === "subjects" && <>
        <RowList>
          {subs.map((sub) => {
            const allocs = allocsOf.get(sub.id) ?? 0, sheets = sheetsOf.get(sub.id) ?? 0;
            const goes = [allocs ? `${allocs} teacher choice${allocs > 1 ? "s" : ""}` : "", sheets ? `${sheets} score sheet${sheets > 1 ? "s" : ""} with their marks` : ""].filter(Boolean).join(" and ");
            return (
              <Sheet key={sub.id} id={`subject-${sub.id}`} look="row" rowTitle={sub.name} title={sub.name}>
                <SheetForm action={renameSubject.bind(null, slug, sub.id)} save="Save">
                  <Field label="Name"><input name="name" defaultValue={sub.name} required className={inputCls} /></Field>
                  <SheetRemove action={deleteSubject.bind(null, slug, sub.id)} label="Remove this subject" title={`Remove ${sub.name}?`} body="Its lessons come off the timetable. Report cards already sent keep it.">
                    <label className="flex items-start gap-2.5 rounded-md bg-danger-soft px-3 py-2.5 text-[14.5px]"><input type="checkbox" name="confirm" required className="mt-1" /> <span>{goes ? `Delete ${goes} too. This cannot be undone.` : "Yes, remove it everywhere."}</span></label>
                  </SheetRemove>
                </SheetForm>
              </Sheet>
            );
          })}
        </RowList>
        <p className="px-1"><Link href="/staff/allocations" className="text-[14.5px] font-medium text-primary">Choose who teaches each subject</Link></p>
      </>}

      {at === "rooms" && (rms.length === 0 ? <Empty title="No rooms yet" hint="Add classrooms, labs and halls, then give each class its room." /> : (
        <RowList>
          {rms.map((r) => (
            <Sheet key={r.id} id={`room-${r.id}`} look="row" rowTitle={r.name} rowSub={[ROOM_KINDS.find(([v]) => v === r.kind)?.[1], r.capacity ? `${r.capacity} seats` : "", r.notes].filter(Boolean).join(", ")} title={r.name}>
              <SheetForm action={updateRoom.bind(null, slug, r.id)} save="Save">
                {roomFields(r)}
                <SheetRemove action={deleteRoom.bind(null, slug, r.id)} label="Remove this room" title={`Remove ${r.name}?`} body="Classes that use it will have no room until you give them another." />
              </SheetForm>
            </Sheet>
          ))}
        </RowList>
      ))}

      {at === "grades" && <>
        <RowList>
          {bands.map((g, i) => <Row key={i} lead={g.grade} title={g.remark || `Grade ${g.grade}`} trailing={<span className="text-[14.5px] text-muted-foreground" data-nums="">{i === 0 ? `${g.min} and above` : `${g.min} to ${bands[i - 1].min - 1}`}</span>} />)}
        </RowList>
        <p className="px-1 text-[14.5px] text-muted-foreground">Class tests count for {scheme?.caWeight ?? 50}% and the exam for {100 - (scheme?.caWeight ?? 50)}%.</p>
      </>}

      {at === "identity" && <>
        <div className={box}><LogoUploader slug={slug} enabled={r2Enabled} currentUrl={logoUrl} /></div>
        <div className={box}>
          <Facts missing="Tap Change to add them." rows={[
            ["School colour", b.primaryColor ? <span className="inline-flex items-center gap-2"><i className="h-5 w-5 rounded-full border border-border" style={{ background: b.primaryColor }} />{b.primaryColor}</span> : null],
            ["Motto", b.motto], ["Address", b.address], ["Phone", b.phone], ["Email", b.email], ["Head's WhatsApp", school.ownerPhone],
          ]} />
        </div>
      </>}

      {at === "signatures" && <>
        <p className="px-1 text-[15px]">
          {ds.headSigKey ? "The head teacher's signature is on every paper." : ds.adminSigKey ? "The main admin's signature is on every paper until the head teacher's is added." : "No signature yet. Papers show a blank line to sign on."}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          {([
            ["headSigKey", "Head teacher's signature", "Goes on every paper", headSigUrl, false],
            ["adminSigKey", "Main admin's signature", "Used until the head teacher's is added", adminSigUrl, false],
            ["stampKey", "School stamp", "Printed beside the signature", stampUrl, true],
          ] as const).map(([slot, label, hint, url, isStamp]) => (
            <div key={slot} className={box}>
              <DocImageUploader slug={slug} slot={slot} label={label} hint={hint} enabled={r2Enabled} currentUrl={url} stamp={isStamp} />
              {url && (
                <form action={clearDocImage.bind(null, slug, slot)} className="mt-1">
                  <ConfirmButton danger className="inline-flex min-h-10 items-center text-[14px] font-medium text-danger" title={`Remove the ${label.toLowerCase()}?`} body="Papers print without it until another is added." confirmLabel="Remove it">Remove</ConfirmButton>
                </form>
              )}
            </div>
          ))}
        </div>
        <p className="px-1 text-[14px] text-muted-foreground">Dark ink on white paper, photographed straight on, prints best.</p>
      </>}
    </div>
  );
}
