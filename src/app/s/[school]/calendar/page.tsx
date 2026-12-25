import { ConfirmButton } from "@/ui/confirm";
import { schoolNow } from "@/core/clock";
import { getHolidayMap, isWeekend } from "@/core/calendar";
import { plansOf } from "@/core/term-plan";
import { PLAN_WORDS, type PlanKind } from "@/core/term-phase";
import Link from "next/link";
import { and, eq, gte, lte } from "drizzle-orm";
import { CalendarRange, ChevronLeft, ChevronRight, Flag } from "lucide-react";
import { db } from "@/db";
import { events, holidays, terms, academicYears, classes } from "@/db/schema";
import { requireModule, getCurrentTerm } from "@/core/school-context";
import { getParentChildren, getStudentSelf } from "@/core/portal";
import { addCalendarEvent, addHoliday, removeHoliday } from "./actions";
import { Sheet, SheetForm } from "@/ui/sheet";
import { Card, Field, PageHeader, inputCls, btnGhostCls } from "@/ui/kit";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July",
  "August", "September", "October", "November", "December"];
const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** One school calendar for everyone: term opening/closing days, holidays the
 *  school has marked, and events — the same events the Announcements page
 *  posts. Weekends sit greyed out: school runs Monday to Friday. */
export default async function SchoolCalendar({ params, searchParams }: {
  params: Promise<{ school: string }>;
  searchParams: Promise<{ m?: string }>;
}) {
  const { school: slug } = await params;
  const { m } = await searchParams;
  const { school, user } = await requireModule(slug, "comms");
  const isAdmin = ["admin", "platform_admin"].includes(user.role);

  const now = schoolNow(school);
  const [yy, mm] = /^\d{4}-\d{2}$/.test(m ?? "")
    ? (m as string).split("-").map(Number)
    : [now.getUTCFullYear(), now.getUTCMonth() + 1];
  const first = new Date(Date.UTC(yy, mm - 1, 1));
  const last = new Date(Date.UTC(yy, mm, 0)); // last day of month
  const firstIso = first.toISOString().slice(0, 10);
  const lastIso = last.toISOString().slice(0, 10);
  const prev = `${mm === 1 ? yy - 1 : yy}-${String(mm === 1 ? 12 : mm - 1).padStart(2, "0")}`;
  const next = `${mm === 12 ? yy + 1 : yy}-${String(mm === 12 ? 1 : mm + 1).padStart(2, "0")}`;
  const todayIso = now.toISOString().slice(0, 10);

  const [evts, hols, allTerms, yrs, cls, current] = await Promise.all([
    db.select().from(events).where(and(eq(events.schoolId, school.id),
      gte(events.startsAt, new Date(firstIso + "T00:00:00Z")),
      lte(events.startsAt, new Date(lastIso + "T23:59:59Z")))),
    db.select().from(holidays).where(eq(holidays.schoolId, school.id)),
    db.select().from(terms).where(eq(terms.schoolId, school.id)),
    db.select().from(academicYears).where(eq(academicYears.schoolId, school.id)),
    db.select().from(classes).where(eq(classes.schoolId, school.id)),
    getCurrentTerm(school.id),
  ]);

  // families see school-wide + their own classes only — same rule as the feed
  let visible: Set<string> | null = null;
  if (user.role === "parent")
    visible = new Set((await getParentChildren(school.id, user.id)).map((k) => k.classId).filter(Boolean) as string[]);
  else if (user.role === "student")
    visible = new Set([(await getStudentSelf(school.id, user.id))?.classId].filter(Boolean) as string[]);
  const seeEvts = visible ? evts.filter((e) => !e.classId || visible.has(e.classId)) : evts;
  // the term plan: every key date on the grid, the break as days off
  const plans = (await plansOf(allTerms.map((t) => t.id))).filter((p) => isAdmin || user.role === "teacher" || p.kind !== "scores_due");
  const planOn = (iso: string) => plans.filter((p) => p.kind !== "midterm" && (iso === p.startsOn || (p.kind === "exams" && iso > p.startsOn && iso <= p.endsOn && !isWeekend(iso))));
  const offDays = await getHolidayMap(school.id);
  const className = new Map(cls.map((c) => [c.id, c.name]));
  const yearName = new Map(yrs.map((y) => [y.id, y.name]));

  const evtsByDate = new Map<string, typeof seeEvts>();
  for (const e of seeEvts) {
    const d = e.startsAt.toISOString().slice(0, 10);
    if (!evtsByDate.has(d)) evtsByDate.set(d, []);
    evtsByDate.get(d)!.push(e);
  }
  const termMarks = new Map<string, string>();
  for (const t of allTerms) {
    const y = yearName.get(t.yearId) ?? "";
    termMarks.set(t.startsAt, `${t.name} begins (${y})`);
    termMarks.set(t.endsAt, `${t.name} ends`);
  }

  // grid: full weeks (Mon-aligned) covering the month
  const cursor = new Date(first);
  cursor.setUTCDate(cursor.getUTCDate() - ((cursor.getUTCDay() + 6) % 7));
  const weeks: string[][] = [];
  while (cursor.toISOString().slice(0, 10) <= lastIso) {
    const row: string[] = [];
    for (let d = 0; d < 7; d++) {
      row.push(cursor.toISOString().slice(0, 10));
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    weeks.push(row);
  }

  // "coming up" — the next few things after today, any month
  const upHols = hols.filter((h) => h.date >= todayIso).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4);
  const upEvts = (await db.select().from(events)
    .where(and(eq(events.schoolId, school.id), gte(events.startsAt, now)))
    .orderBy(events.startsAt).limit(8))
    .filter((e) => !visible || !e.classId || visible.has(e.classId)).slice(0, 5);

  const fmtD = (iso: string) =>
    new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

  // term plan, events and holidays in one list, soonest first
  const coming = [
    ...plans.filter((p) => p.endsOn >= todayIso).map((p) => ({ key: p.id, on: p.startsOn, dot: "bg-warning", title: PLAN_WORDS[p.kind as PlanKind].label,
      when: `${fmtD(p.startsOn)}${p.endsOn > p.startsOn ? ` to ${fmtD(p.endsOn)}` : ""}${p.kind === "midterm" ? " · no school" : ""}` })),
    ...upEvts.map((e) => { const d = e.startsAt.toISOString().slice(0, 10);
      return { key: e.id, on: d, dot: "bg-primary", title: e.title, when: `${fmtD(d)}${e.classId ? ` · ${className.get(e.classId)}` : ""}` }; }),
    ...upHols.map((h) => ({ key: h.id, on: h.date, dot: "bg-danger", title: h.name, when: `${fmtD(h.date)} · no school` })),
  ].sort((a, b) => a.on.localeCompare(b.on)).slice(0, 8);

  return (
    <div className="grid max-w-6xl gap-6 lg:grid-cols-[1fr_300px]">
      <div>
        <PageHeader title="Calendar"
          sub={current ? `${current.year?.name} · ${current.name}` : "The school's year at a glance"}
          action={isAdmin ? (
            <Sheet id="event" label="Add an event" title="Add an event" sub="Parents and staff see it in the app.">
              <SheetForm action={addCalendarEvent.bind(null, slug)} save="Add to calendar" pending="Adding…">
                <Field label="What is happening?"><input name="title" required className={inputCls} /></Field>
                <Field label="When"><input name="startsAt" type="datetime-local" required className={inputCls} /></Field>
                <Field label="Who it is for">
                  <select name="classId" className={inputCls}>
                    <option value="">Whole school</option>
                    {cls.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </Field>
              </SheetForm>
            </Sheet>
          ) : undefined} />
        {isAdmin && (
          <div className="mb-4 flex flex-wrap gap-2">
            <Link href="/calendar/plan" className={btnGhostCls}>Term plan</Link>
            <Sheet id="holiday" look="ghost" label="Mark a holiday" title="Mark a holiday" sub="No register is expected on that day.">
              <SheetForm action={addHoliday.bind(null, slug)} save="Mark holiday" pending="Marking…">
                <Field label="Name"><input name="name" required placeholder="Farmers' Day" className={inputCls} /></Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="From"><input name="from" type="date" required className={inputCls} /></Field>
                  <Field label="To" optional><input name="to" type="date" className={inputCls} /></Field>
                </div>
              </SheetForm>
            </Sheet>
            {hols.length > 0 && (
              <Sheet id="holidays" look="ghost" label="Holidays marked" title="Holidays marked" sub={`${hols.length} so far`}>
                <ul className="divide-y divide-border">
                  {[...hols].sort((a, b) => b.date.localeCompare(a.date)).map((h) => (
                    <li key={h.id} className="flex min-h-13 items-center justify-between gap-3 py-1.5">
                      <span className="min-w-0"><span className="block text-[15.5px] font-medium">{h.name}</span><span className="block text-[13.5px] text-muted-foreground" data-nums="">{fmtD(h.date)}</span></span>
                      <form action={removeHoliday.bind(null, slug, h.id)}>
                        <ConfirmButton danger className={btnGhostCls + " text-danger"} title={`Remove ${h.name}?`} body="Registers will be expected on that day again." confirmLabel="Remove it">Remove</ConfirmButton>
                      </form>
                    </li>
                  ))}
                </ul>
              </Sheet>
            )}
          </div>
        )}
        <Card className="max-md:p-3">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold" data-nums="">{MONTHS[mm - 1]} {yy}</h2>
            <div className="flex items-center gap-1">
              <Link aria-label="Previous month" href={`/calendar?m=${prev}`}
                className="flex h-10 w-10 items-center justify-center rounded-md border border-border hover:bg-muted"><ChevronLeft size={15} /></Link>
              <Link href="/calendar"
                className="flex h-10 items-center rounded-md border border-border px-3 text-[14px] font-medium hover:bg-muted">Today</Link>
              <Link aria-label="Next month" href={`/calendar?m=${next}`}
                className="flex h-10 w-10 items-center justify-center rounded-md border border-border hover:bg-muted"><ChevronRight size={15} /></Link>
            </div>
          </div>
          <table className="mt-3 w-full table-fixed border-collapse">
            <thead>
              <tr>
                {DOW.map((d, i) => (
                  <th key={d} className={`border border-border px-1 py-1 text-[12.5px] font-semibold ${i >= 5 ? "w-[9%] max-md:w-auto bg-muted/60 text-faint" : "text-muted-foreground"}`}>
                    {d}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {weeks.map((row, wi) => (
                <tr key={wi}>
                  {row.map((iso, di) => {
                    const inMonth = iso.slice(0, 7) === `${yy}-${String(mm).padStart(2, "0")}`;
                    const weekend = di >= 5;
                    const hol = offDays.get(iso);
                    const mark = termMarks.get(iso);
                    const dayEvts = evtsByDate.get(iso) ?? [];
                    const isToday = iso === todayIso;
                    return (
                      <td key={iso} className={`h-20 select-none border border-border p-1 align-top max-md:h-12 max-md:text-center
                        ${weekend ? "bg-muted/60" : hol ? "bg-danger-soft/70" : ""}
                        ${inMonth ? "" : "opacity-35"}`}>
                        <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[12.5px]
                          ${isToday ? "bg-primary font-bold text-primary-foreground" : weekend ? "text-faint" : "font-medium"}`}
                          data-nums="">
                          {Number(iso.slice(8, 10))}
                        </span>
                        {weekend && inMonth && wi === 0 && (
                          <span className="block text-[10.5px] uppercase tracking-wide text-faint max-md:hidden">off</span>
                        )}
                        {/* a phone has no room for words in a day: a dot each, and the list below says what they are */}
                        {inMonth && (mark || hol || planOn(iso).length || dayEvts.length) ? (
                          <span className="mt-1 flex justify-center gap-0.5 md:hidden">
                            {hol && <i className="h-1.5 w-1.5 rounded-full bg-danger" />}
                            {!hol && planOn(iso).length > 0 && <i className="h-1.5 w-1.5 rounded-full bg-warning" />}
                            {(mark || dayEvts.length > 0) && <i className="h-1.5 w-1.5 rounded-full bg-primary" />}
                          </span>
                        ) : null}
                        {mark && (
                          <span className="mt-0.5 block truncate rounded max-md:hidden bg-primary/10 px-1 py-0.5 text-[11px] font-semibold text-primary" title={mark}>
                            <Flag size={9} className="mr-0.5 inline" />{mark}
                          </span>
                        )}
                        {hol && (
                          <span className="mt-0.5 block truncate rounded max-md:hidden bg-danger/10 px-1 py-0.5 text-[11px] font-medium text-danger" title={hol}>
                            {hol}
                          </span>
                        )}
                        {!hol && planOn(iso).map((p) => (
                          <span key={p.id} title={PLAN_WORDS[p.kind as PlanKind].label}
                            className="mt-0.5 block truncate rounded max-md:hidden bg-warning-soft px-1 py-0.5 text-[11px] font-semibold text-warning">
                            {PLAN_WORDS[p.kind as PlanKind].label}
                          </span>
                        ))}
                        {dayEvts.slice(0, 2).map((e) => (
                          <span key={e.id} title={`${e.title}${e.classId ? ` · ${className.get(e.classId)}` : ""}`}
                            className="mt-0.5 block truncate rounded max-md:hidden bg-brand-soft px-1 py-0.5 text-[11px] font-medium text-primary">
                            {e.title}
                          </span>
                        ))}
                        {dayEvts.length > 2 && (
                          <span className="block text-[11px] text-muted-foreground max-md:hidden" data-nums="">+{dayEvts.length - 2} more</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {/* the month in words: what each dot is */}
          <ul className="mt-3 divide-y divide-border md:hidden">
            {weeks.flat().filter((iso) => iso.slice(0, 7) === `${yy}-${String(mm).padStart(2, "0")}`).flatMap((iso) => [
              ...(termMarks.get(iso) ? [{ k: iso + "m", iso, dot: "bg-primary", w: termMarks.get(iso)! }] : []),
              ...(offDays.get(iso) ? [{ k: iso + "h", iso, dot: "bg-danger", w: `${offDays.get(iso)}, no school` }] : []),
              ...(offDays.get(iso) ? [] : planOn(iso).filter((p) => p.startsOn === iso).map((p) => ({ k: p.id, iso, dot: "bg-warning", w: `${PLAN_WORDS[p.kind as PlanKind].label}${p.endsOn > p.startsOn ? `, to ${fmtD(p.endsOn)}` : ""}` }))),
              ...(evtsByDate.get(iso) ?? []).map((e) => ({ k: e.id, iso, dot: "bg-primary", w: `${e.title}${e.classId ? `, ${className.get(e.classId)}` : ""}` })),
            ]).map((x) => (
              <li key={x.k} className="flex items-baseline gap-3 py-2 text-[15px]"><span className="w-24 shrink-0 whitespace-nowrap text-[14px] text-muted-foreground" data-nums="">{fmtD(x.iso)}</span><i className={`h-2 w-2 shrink-0 rounded-full ${x.dot}`} /><span className="min-w-0">{x.w}</span></li>
            ))}
          </ul>
          <p className="mt-2 text-[13.5px] text-muted-foreground">Red is no school, amber is the term plan.</p>
        </Card>
      </div>

      <div className="space-y-4">
        <Card className="max-md:hidden">
          <h2 className="flex items-center gap-2 font-semibold"><CalendarRange size={15} className="text-primary" /> Coming up</h2>
          <ul className="mt-2.5 space-y-2 text-sm">
            {coming.map((c) => (
              <li key={c.key} className="flex items-start gap-2">
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${c.dot}`} />
                <span className="min-w-0">
                  <span className="font-medium">{c.title}</span>
                  <span className="block text-[13px] text-muted-foreground" data-nums="">{c.when}</span>
                </span>
              </li>
            ))}
            {coming.length === 0 && <li className="text-muted-foreground">Nothing coming up yet.</li>}
          </ul>
        </Card>

      </div>
    </div>
  );
}
