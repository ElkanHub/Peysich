import { fmtDate } from "@/lib/day";
import { Fold } from "@/ui/person";
import { schoolToday } from "@/core/clock";
import Link from "next/link";
import { and, eq, inArray } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { classes, students, attendanceRecords, staff, studentGuardians } from "@/db/schema";
import { requireModule, getTeacherScope } from "@/core/school-context";
import { getHolidayMap, isWeekend } from "@/core/calendar";
import { PageHeader, Card, btnCls, btnGhostCls, StatStrip, Stat, SectionHead, RowList, Row } from "@/ui/kit";
import { SubmitButton } from "@/ui/feedback";
import { Register } from "./register";
import { remindClassTeacher, lastNudgeToday } from "../actions";

const hhmm = (d: Date) =>
  d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Accra" });

/** One class register. For the CLASS TEACHER, marking is the primary job.
 *  For an ADMIN this is a monitoring view: the class teacher on top with a
 *  send-reminder button; marking on their behalf sits behind "Mark it myself". */
export default async function ClassRegister({ params, searchParams }: {
  params: Promise<{ school: string; classId: string }>;
  searchParams: Promise<{ date?: string; mark?: string }>;
}) {
  const { school: slug, classId } = await params;
  const { date: dateParam, mark } = await searchParams;
  const { school, user } = await requireModule(slug, "attendance", ["admin", "teacher"]);
  const [cls] = await db.select().from(classes)
    .where(and(eq(classes.id, classId), eq(classes.schoolId, school.id)));
  if (!cls) notFound();

  const isTeacher = user.role === "teacher";
  if (isTeacher) {
    const scope = await getTeacherScope(school.id, user.id);
    if (!scope?.homeroomIds.has(classId)) notFound(); // subject teachers have no register here
  }

  const today = schoolToday(school);
  // admins may open a PAST day to correct it from the record book
  const date = !isTeacher && dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) && dateParam <= today
    ? dateParam : today;

  // weekends and holidays: say so plainly, nothing to mark
  const holidayMap = await getHolidayMap(school.id);
  const holiday = holidayMap.get(date);
  if (isWeekend(date) || holiday) {
    return (
      <div className="max-w-lg">
        <PageHeader title={cls.name} sub={date === today ? "Register" : `Register · ${date}`} />
        <Card>
          <p className="text-[22px] font-bold">No school today</p>
          <p className="mt-1 text-[15px] text-muted-foreground">
            {holiday ? `${holiday}, ${date}.` : `${date} is a weekend.`} There is no register to keep.
          </p>
          <Link href="/attendance" className={btnGhostCls + " mt-4"}>Back to attendance</Link>
        </Card>
      </div>
    );
  }

  const [roster, existing, [classTeacher]] = await Promise.all([
    db.select({
      id: students.id, firstName: students.firstName, lastName: students.lastName, photoUrl: students.photoUrl,
    }).from(students)
      .where(and(eq(students.schoolId, school.id), eq(students.classId, classId),
        eq(students.status, "active")))
      .orderBy(students.lastName),
    db.select().from(attendanceRecords)
      .where(and(eq(attendanceRecords.schoolId, school.id),
        eq(attendanceRecords.classId, classId), eq(attendanceRecords.date, date))),
    (cls.formMasterId ?? cls.classTeacherId)
      ? db.select().from(staff).where(eq(staff.id, (cls.formMasterId ?? cls.classTeacherId)!))
      : Promise.resolve([null]),
  ]);
  const { presignDownload, r2Enabled } = await import("@/lib/r2");
  const rosterWithPhotos = await Promise.all(roster.map(async (r) => ({
    ...r, photoUrl: r.photoUrl && r2Enabled ? await presignDownload(r.photoUrl).catch(() => null) : null,
  })));
  const statusMap = Object.fromEntries(existing.map((r) => [r.studentId, r.status]));
  const marked = existing.length > 0;
  const present = existing.filter((r) => r.status !== "absent").length;
  const absentIds = existing.filter((r) => r.status === "absent").map((r) => r.studentId);

  // the saved banner: when it was saved, and how many parents were texted
  // (every guardian of every child recorded absent today)
  let saved: { at: string; told: number } | undefined;
  if (marked) {
    const at = hhmm(existing.reduce((m, r) => (r.createdAt > m ? r.createdAt : m), existing[0].createdAt));
    const told = absentIds.length && date === today
      ? (await db.select({ id: studentGuardians.guardianId }).from(studentGuardians)
        .where(inArray(studentGuardians.studentId, absentIds))).length
      : 0;
    saved = { at, told };
  }
  // key: a fresh save remounts the register so it opens locked
  const register = (
    <Register key={saved ? saved.at + JSON.stringify(statusMap) : "new"}
      slug={slug} classId={classId} className={cls.name} roster={rosterWithPhotos} initial={statusMap}
      date={date === today ? undefined : date} saved={saved} />
  );

  // ── class teacher: straight to marking ──
  if (isTeacher) {
    return (
      <div className="max-w-lg">
        <PageHeader title={cls.name} sub="Everyone starts as present. Tap only who is late or absent, then save." />
        {register}
      </div>
    );
  }

  // ── admin correcting a past day: straight to the register, clearly dated ──
  if (date !== today) {
    return (
      <div className="max-w-lg">
        <PageHeader title={cls.name}
          sub={`Correcting ${fmtDate(date, { weekday: true })}. Your name is kept with the change.`} />
        {register}
      </div>
    );
  }

  // ── admin: monitor first, mark-on-behalf tucked away ──
  const nudge = marked ? null : await lastNudgeToday(school.id, classId);
  const first = classTeacher?.name.split(" ")[0];
  return (
    <div className="max-w-lg">
      <PageHeader title={cls.name} sub={`Today's register, ${fmtDate(today, { weekday: true })}.`} />

      {marked ? (() => {
        const by = (s: string) => roster.filter((r) => (statusMap[r.id] ?? "present") === s);
        const absent = by("absent"), late = by("late");
        return (
          <>
            <StatStrip cols={3}>
              <Stat label="In school" value={String(present)} hint={`of ${existing.length}`} />
              <Stat label="Absent" value={String(absent.length)} tone={absent.length ? "danger" : "default"} hint={saved ? `${saved.told} parent${saved.told === 1 ? "" : "s"} told` : undefined} />
              <Stat label="Late" value={String(late.length)} tone={late.length ? "warning" : "default"} />
            </StatStrip>
            {([["Absent today", absent], ["Late today", late]] as const).map(([title, kids]) => kids.length > 0 && (
              <section key={title} className="mb-5"><SectionHead title={title} className="mt-0" />
                <RowList>{kids.map((s) => <Row key={s.id} href={`/students/${s.id}`} title={`${s.lastName}, ${s.firstName}`} />)}</RowList></section>
            ))}
            <div className="rounded-lg bg-card px-4 shadow-[var(--shadow-sm)]">
              <Fold title={absent.length + late.length ? "Everyone else was present" : "Everyone was present"} hint={`${roster.length - absent.length - late.length} children${saved ? `. Saved at ${saved.at}` : ""}`}>
                <p className="text-[15px] leading-relaxed">{by("present").map((s) => `${s.firstName} ${s.lastName}`).join(", ")}</p>
              </Fold>
            </div>
          </>
        );
      })() : (
        <Card>
          <p className="text-[17px] font-semibold">Not marked yet</p>
          <p className="mt-1 text-[15px] text-muted-foreground">{roster.length} children. {classTeacher ? `${classTeacher.name} marks this register.` : "This class has no teacher yet, so nobody will mark it."}</p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {classTeacher ? <>
              <form action={remindClassTeacher.bind(null, slug, classId)}><SubmitButton className={btnCls} pendingText="Sending…">Remind {first}</SubmitButton></form>
              {classTeacher.phone && <a href={`tel:${classTeacher.phone.replace(/\s/g, "")}`} className={btnGhostCls}>Call {first}</a>}
            </> : <Link href="/staff/allocations" className={btnCls}>Choose a teacher</Link>}
          </div>
          {nudge && <p className="mt-2 text-[14px] text-muted-foreground">Reminded at {hhmm(nudge.sentAt)} by {nudge.sentBy}.</p>}
        </Card>
      )}

      {/* marking is the teacher's job — the admin override is deliberately a step away */}
      <details className="mt-5" open={mark === "1"}>
        <summary className={btnGhostCls + " cursor-pointer list-none"}>
          {marked ? "Correct it myself" : "Mark it myself"}
        </summary>
        <div className="mt-3 rounded-lg border border-border p-4">
          <p className="mb-3 text-[14px] text-muted-foreground">
            For when the class teacher is away. Your name is kept with it.
          </p>
          {register}
        </div>
      </details>
    </div>
  );
}
