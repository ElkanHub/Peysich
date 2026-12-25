import Link from "next/link";
import { and, asc, eq } from "drizzle-orm";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { db } from "@/db";
import { classes, levels } from "@/db/schema";
import { requireModule, getTeacherScope } from "@/core/school-context";
import { schoolToday } from "@/core/clock";
import { getParentChildren, getStudentSelf } from "@/core/portal";
import { getHolidayMap, isWeekend, mondayOf, termWeeks } from "@/core/calendar";
import { childTerms, classTerms, letter, marksBetween } from "@/core/attendance-book";
import { classesDuring, rosterOf, type OnRoll } from "@/core/placement";
import { listTerms, pickerTerms } from "@/core/terms";
import { Sheet, SheetFoot } from "@/ui/sheet";
import { Card, Empty, Field, PageHeader, Tabs, btnGhostCls, inputCls } from "@/ui/kit";
import { DayStrip } from "@/ui/day-strip";
import { WeekBars, rateTone } from "@/ui/marks";
import { Panel } from "@/ui/panel";
import { SoftLink } from "@/ui/soft-link";
import { TermPicker } from "@/ui/term-picker";
import { FullBook } from "./full-book";
import { MARK } from "./marks";
import { WeekTable } from "./week-table";

type Term = Awaited<ReturnType<typeof listTerms>>[number];
/** The term up to the school's today. */
const soFar = (t: Term, today: string) => ({ startsAt: t.startsAt, endsAt: today < t.endsAt ? today : t.endsAt });
type View = "week" | "children" | "book";
const fmt = (d: string, o: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) =>
  new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
/** The record book. Three steps in, and each shows only what it needs:
 *  every class at a glance, one class (a week, its children, or the whole
 *  paper book), one child (their months). Families start at the child. */
export default async function RecordBook({ params, searchParams }: {
  params: Promise<{ school: string }>;
  searchParams: Promise<{ c?: string; t?: string; w?: string; v?: string; s?: string }>;
}) {
  const { school: slug } = await params;
  const sp = await searchParams;
  const { school, user } = await requireModule(slug, "attendance");
  const today = schoolToday(school);
  const all = await listTerms(school.id);
  if (!all.length) return <Empty state="welcome" title="No academic year yet" hint="Set up your year and term dates in Settings first." />;
  const running = all.find((t) => t.state === "open" || t.state === "ended") ?? all.find((t) => t.state === "closed") ?? all.at(-1)!;
  const term = all.find((t) => t.id === sp.t) ?? running;
  const picker = <TermPicker terms={await pickerTerms(school.id, term.id)} active={term.id} drop={["w"]} />;
  const q = (over: Record<string, string | undefined>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ c: sp.c, t: sp.t, v: sp.v, w: sp.w, s: sp.s, ...over })) if (v) u.set(k, v);
    return `/attendance/register?${u}`;
  };

  // ── families: each child's own record, no one else's ──
  if (user.role === "parent" || user.role === "student") {
    const kids = user.role === "parent" ? await getParentChildren(school.id, user.id)
      : [await getStudentSelf(school.id, user.id)].filter((x) => x !== null);
    return (
      <div className="max-w-2xl space-y-4">
        <PageHeader title="Attendance" sub="The school register, exactly as it was marked" />
        <div className="mb-4">{picker}</div>
        {kids.map((k) => (
          <Panel key={k.id + term.id} what={`${k.firstName}'s attendance`} rows={5}>
            <ChildBook schoolId={school.id} child={k} term={term} today={today} />
          </Panel>
        ))}
        {!kids.length && <Empty title="No attendance record yet" hint="Records appear once the class register is marked." />}
      </div>
    );
  }

  // ── staff ──
  const isAdmin = ["admin", "platform_admin"].includes(user.role);
  let mine = await db.select({ id: classes.id, name: classes.name }).from(classes).innerJoin(levels, eq(classes.levelId, levels.id))
    .where(eq(classes.schoolId, school.id)).orderBy(asc(levels.sortOrder), asc(classes.name));
  if (!isAdmin) {
    const scope = await getTeacherScope(school.id, user.id);
    mine = mine.filter((x) => scope?.allClassIds.has(x.id));
    if (!mine.length) return <Empty title="No classes assigned" hint="The record book covers the classes you teach. Ask your admin about allocations." />;
  }
  const at = mine.findIndex((x) => x.id === sp.c);
  const active = at >= 0 ? mine[at] : mine.length === 1 ? mine[0] : null;

  // every class at once
  if (!active) return (
    <div className="max-w-4xl">
      <PageHeader title="Record book" sub="How every class attended, week by week" />
      <div className="mb-4">{picker}</div>
      <Panel key={term.id} what="the record book" rows={8}>
        <EveryClass schoolId={school.id} term={term} today={today} list={mine} href={(id) => q({ c: id, v: undefined, w: undefined })} />
      </Panel>
    </div>
  );

  // one child, seen by the school
  if (sp.s) {
    const kid = (await rosterOf(school.id, active.id, term)).find((k) => k.id === sp.s);
    if (kid) return (
      <div className="max-w-2xl">
        <PageHeader title={`${kid.firstName} ${kid.lastName}`} sub={`${active.name} · ${kid.admissionNo}`} />
        <div className="mb-4">{picker}</div>
        <Panel key={kid.id + term.id} what="this child's attendance" rows={6}><ChildBook schoolId={school.id} child={kid} term={term} today={today} plain /></Panel>
        <Link href={`/students/${kid.id}?tab=academics`} className={btnGhostCls + " mt-4"}>Open the student file</Link>
      </div>
    );
  }

  const view: View = sp.v === "children" || sp.v === "book" ? sp.v : "week";
  const prev = mine[at - 1], next = mine[at + 1];
  return (
    <div className={view === "book" ? "" : "max-w-4xl"}>
      <PageHeader title={active.name} sub="Record book" />
      {mine.length > 1 && (
        <div className="-mt-2 mb-4 flex items-center justify-between text-[14px] font-medium">
          {prev ? <SoftLink href={q({ c: prev.id })} className="inline-flex min-h-10 items-center text-muted-foreground hover:text-primary"><span>← {prev.name}</span></SoftLink> : <span />}
          {next && <SoftLink href={q({ c: next.id })} className="inline-flex min-h-10 items-center text-muted-foreground hover:text-primary"><span>{next.name} →</span></SoftLink>}
        </div>
      )}
      <Tabs active={view} tabs={[
        { key: "week", label: "Week", href: q({ v: undefined }) },
        { key: "children", label: "Children", href: q({ v: "children" }) },
        { key: "book", label: "Full book", href: q({ v: "book" }) },
      ]} />
      <div className="mb-4">{picker}</div>
      <Panel key={`${active.id}:${term.id}:${view}`} what={`${active.name}'s record`} rows={8}>
        {view === "week" && <ClassWeek schoolId={school.id} term={term} classId={active.id} today={today} w={sp.w} q={q} />}
        {view === "children" && <ClassChildren schoolId={school.id} term={term} classId={active.id} today={today} q={q} />}
        {view === "book" && <Book schoolId={school.id} term={term} classId={active.id} today={today} />}
      </Panel>
      {isAdmin && term.state !== "closed" && (
        // marks are never edited here: pick the day and re-mark it; the record keeps who edited
        <div className="mt-5"><Sheet id="correct" look="ghost" label="Correct a past day" title="Correct a past day" sub={`${active.name}. The record keeps who changed it.`}>
          <form action={`/attendance/${active.id}`} method="get" className="flex flex-1 flex-col">
            <div className="flex-1"><Field label="Which day?"><input name="date" type="date" min={term.startsAt} max={today < term.endsAt ? today : term.endsAt} required className={inputCls} /></Field></div>
            <SheetFoot save="Open that register" />
          </form>
        </Sheet></div>
      )}
    </div>
  );
}

/* ── every class ── */
async function EveryClass({ schoolId, term, today, list, href }: {
  schoolId: string; term: Term; today: string; list: { id: string; name: string }[]; href: (id: string) => string;
}) {
  const by = await classTerms(schoolId, soFar(term, today), list.map((c) => c.id), term);
  const rates = [...by.values()].map((c) => c.rate).filter((r) => r !== null);
  if (!rates.length) return <Empty title="No registers yet" hint={`Nothing was marked in ${term.name}, ${term.year.name}.`} />;
  const low = [...by.values()].filter((c) => (c.rate ?? 100) < 85).length;
  return (
    <>
      <p className="mb-3 text-[15px]" data-nums="">
        <b>{Math.round(rates.reduce((a, b) => a + b, 0) / rates.length)}%</b> in school on an average day.{" "}
        <span className="text-muted-foreground">{low ? `${low} class${low === 1 ? "" : "es"} below 85%.` : "Every class is above 85%."}</span>
      </p>
      <Card className="divide-y divide-border p-0">
        {list.map((c) => {
          const d = by.get(c.id);
          return (
            <SoftLink key={c.id} href={href(c.id)} className="flex min-h-[64px] items-center gap-4 px-4 py-2.5 transition-colors first:rounded-t-lg last:rounded-b-lg hover:bg-muted/50 active:bg-muted">
              <span className="w-28 shrink-0 sm:w-40">
                <span className="block truncate text-[15px] font-semibold">{c.name}</span>
                <span className="block text-[13px] text-muted-foreground" data-nums="">{d ? `${d.absences} absence${d.absences === 1 ? "" : "s"}` : "no registers"}</span>
              </span>
              <span className="min-w-0 flex-1">{d && <>
                <WeekBars weeks={d.weeks} className="h-6 w-full md:hidden" />
                <span className="flex gap-1 text-[12.5px] max-md:hidden" data-nums="">{d.weeks.map((v, i) => (
                  <span key={i} title={`Week ${i + 1}`} className={`flex h-8 flex-1 items-center justify-center rounded ${v === null ? "bg-muted/50" : v < 85 ? "bg-danger-soft font-semibold text-danger" : v < 92 ? "bg-warning-soft text-warning" : "bg-success-soft text-success"}`}>{v ?? ""}</span>
                ))}</span></>}</span>
              <b className={`w-12 shrink-0 text-right text-[16px] ${rateTone(d?.rate ?? null)}`} data-nums="">{d?.rate != null ? `${d.rate}%` : "—"}</b>
            </SoftLink>
          );
        })}
      </Card>
      <p className="mt-2 text-[13px] text-muted-foreground">One <span className="md:hidden">bar</span><span className="max-md:hidden">box</span> a week: the share in school. Green is 92% and above, amber 85% to 91%, red below 85%.</p>
    </>
  );
}

/* ── one class, one week: five days fit any phone ── */
async function ClassWeek({ schoolId, term, classId, today, w, q }: {
  schoolId: string; term: Term; classId: string; today: string; w?: string; q: (o: Record<string, string | undefined>) => string;
}) {
  const weeks = termWeeks(term);
  const live = weeks.findIndex((x) => x.monday === mondayOf(today));
  const asked = Number(w) - 1;
  const i = weeks[asked] ? asked : live >= 0 ? live : weeks.length - 1;
  const wk = weeks[i];
  const [roster, sums, marks, holidays] = await Promise.all([
    rosterOf(schoolId, classId, term), classTerms(schoolId, soFar(term, today), [classId], term),
    marksBetween(schoolId, wk.days[0], wk.days[4], { classId }), getHolidayMap(schoolId),
  ]);
  if (!roster.length) return <Empty title="No children on the roll" hint="Nobody was enrolled in this class that term." />;
  const sum = sums.get(classId);
  const cells = roster.map((k) => ({ k, days: wk.days.map((d) => letter(d, marks.get(k.id)?.get(d), term, holidays, today)) }))
    // a child who left before this week has nothing to show in it
    .filter((r) => r.k.status === "active" || term.state === "closed" || r.days.some((x) => "PLA".includes(x)));
  const nav = "flex h-10 w-10 items-center justify-center rounded-md text-muted-foreground hover:bg-muted";
  return (
    <Card className="p-0">
      <div className="px-4 pb-1 pt-3">
        <div className="flex items-center justify-between">
          {i > 0 ? <SoftLink aria-label="Earlier week" href={q({ w: String(i) })} className={nav}><ChevronLeft size={18} /></SoftLink> : <span className="w-10" />}
          <p className="text-center text-[15px] font-semibold" data-nums="">Week {wk.n}
            <span className="ml-2 font-normal text-muted-foreground">{fmt(wk.days[0])} to {fmt(wk.days[4])}</span></p>
          {i < weeks.length - 1 && weeks[i + 1].monday <= today ? <SoftLink aria-label="Later week" href={q({ w: String(i + 2) })} className={nav}><ChevronRight size={18} /></SoftLink> : <span className="w-10" />}
        </div>
        {/* the term as a row of bars: tap one to go to that week */}
        <div className="relative mt-1.5">
          <WeekBars weeks={sum?.weeks ?? weeks.map(() => null)} active={i} className="h-8 w-full" />
          <div className="absolute inset-0 flex">
            {weeks.map((x, n) => x.monday <= today
              ? <SoftLink key={x.n} href={q({ w: String(x.n) })} aria-label={`Week ${x.n}`} className="flex-1 rounded hover:bg-foreground/5"><span /></SoftLink>
              : <span key={n} className="flex-1" />)}
          </div>
        </div>
      </div>
      <WeekTable base={q({ s: undefined })} rows={cells.map(({ k, days }) => [k.id, `${k.lastName}, ${k.firstName}`, days.join("")])}
        days={wk.days.map((d) => ({ name: fmt(d, { weekday: "short" }).slice(0, 3), n: Number(d.slice(8)), today: d === today, off: holidays.get(d) ?? null }))} />
      <Legend />
    </Card>
  );
}
const Legend = () => (
  <p className="border-t border-border px-4 py-2.5 text-[13px] text-muted-foreground">
    <span className="text-success">✓ present</span> · <span className="text-warning">L late</span> · <span className="font-medium text-danger">A absent</span> · <span>· not marked</span> · grey is a day off
  </p>
);

/* ── one class, its children: who needs a word with home ── */
async function ClassChildren({ schoolId, term, classId, today, q }: {
  schoolId: string; term: Term; classId: string; today: string; q: (o: Record<string, string | undefined>) => string;
}) {
  const [roster, sums, marks, holidays] = await Promise.all([
    rosterOf(schoolId, classId, term), childTerms(schoolId, soFar(term, today), { classId }),
    marksBetween(schoolId, term.startsAt, soFar(term, today).endsAt, { classId }), getHolidayMap(schoolId),
  ]);
  const days = termWeeks(term).flatMap((w) => w.days);
  const rows = roster.map((k) => ({ k, t: sums.get(k.id) })).sort((a, b) => (a.t?.rate ?? 101) - (b.t?.rate ?? 101) || a.k.lastName.localeCompare(b.k.lastName));
  if (!rows.length) return <Empty title="No children on the roll" hint="Nobody was enrolled in this class that term." />;
  return (
    <>
      <p className="mb-3 text-[14px] text-muted-foreground">Lowest attendance first. Each tick is a day: tall red is absent, amber is late.</p>
      <Card className="divide-y divide-border p-0">
        {rows.map(({ k, t }) => (
          <SoftLink key={k.id} href={q({ s: k.id })} className="grid min-h-[64px] grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5 px-4 py-2.5 transition-colors first:rounded-t-lg last:rounded-b-lg hover:bg-muted/50 sm:grid-cols-[200px_1fr_auto]">
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-semibold">{k.lastName}, {k.firstName}</span>
              <span className="block text-[13px] text-muted-foreground" data-nums="">
                {t ? `${t.absent} absent${t.late ? ` · ${t.late} late` : ""}` : "no marks"}{k.status !== "active" && term.state !== "closed" ? " · left" : ""}
              </span>
            </span>
            <span className="min-w-0 max-sm:order-last max-sm:col-span-2">
              <DayStrip label={`${k.firstName}'s term`} marks={days.map((d) => letter(d, marks.get(k.id)?.get(d), term, holidays, today)).join("")} />
            </span>
            <b className={`w-12 text-right text-[16px] ${rateTone(t?.rate ?? null)}`} data-nums="">{t?.rate != null ? `${t.rate}%` : "—"}</b>
          </SoftLink>
        ))}
      </Card>
    </>
  );
}

/* ── the paper book, whole: for a big screen or the printer ── */
async function Book({ schoolId, term, classId, today }: { schoolId: string; term: Term; classId: string; today: string }) {
  const [roster, marks, holidays] = await Promise.all([
    rosterOf(schoolId, classId, term), marksBetween(schoolId, term.startsAt, soFar(term, today).endsAt, { classId }), getHolidayMap(schoolId),
  ]);
  const weeks = termWeeks(term), days = weeks.flatMap((w) => w.days);
  return <FullBook days={days} rows={roster.map((k) => [`${k.lastName}, ${k.firstName}`, days.map((d) => letter(d, marks.get(k.id)?.get(d), term, holidays, today)).join("")])} />;
}

/* ── one child: the months of the term, and the days that need a reason ── */
async function ChildBook({ schoolId, child, term, today, plain }: {
  schoolId: string; child: Pick<OnRoll, "id" | "firstName" | "lastName">; term: Term; today: string; plain?: boolean;
}) {
  const [marks, holidays, was] = await Promise.all([
    marksBetween(schoolId, term.startsAt, soFar(term, today).endsAt, { studentIds: [child.id] }), getHolidayMap(schoolId),
    plain ? null : classesDuring(schoolId, [child.id], term),
  ]);
  const mine = marks.get(child.id) ?? new Map<string, string>();
  const classId = was?.get(child.id);
  const [cls] = classId ? await db.select({ name: classes.name }).from(classes).where(and(eq(classes.id, classId), eq(classes.schoolId, schoolId))) : [];
  const n = mine.size, absent = [...mine].filter(([, s]) => s === "absent").map(([d]) => d).sort(), late = [...mine].filter(([, s]) => s === "late").map(([d]) => d).sort();
  const rate = n ? Math.round(((n - absent.length) / n) * 100) : null;
  const months: string[] = [];
  for (let m = term.startsAt.slice(0, 7); m <= term.endsAt.slice(0, 7); m = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 1)).toISOString().slice(0, 7)) months.push(m);
  return (
    <Card>
      {!plain && <h2 className="text-[17px] font-semibold">{child.firstName} {child.lastName} <span className="text-[14px] font-normal text-muted-foreground">{cls?.name ?? ""}</span></h2>}
      {n === 0 ? <p className="mt-1 text-[14.5px] text-muted-foreground">No register was marked for {child.firstName} in {term.name}, {term.year.name}.</p> : (
        <>
          <p className={plain ? "" : "mt-2"} data-nums="">
            <span className={`text-[32px] font-bold leading-none tracking-tight ${rateTone(rate)}`}>{rate}%</span>
            <span className="ml-2.5 text-[14.5px] text-muted-foreground">in school {n - absent.length} of {n} days{late.length ? `, late ${late.length === 1 ? "once" : `${late.length} times`}` : ""}</span>
          </p>
          <div className="mt-4 grid gap-x-6 gap-y-5 sm:grid-cols-2">
            {months.map((m) => <Month key={m} m={m} term={term} marks={mine} holidays={holidays} today={today} />)}
          </div>
          <p className="mt-4 text-[14px]" data-nums="">
            <b>{absent.length ? "Days absent: " : "Never absent this term."}</b>
            <span className="text-muted-foreground">{absent.map((d) => fmt(d, { weekday: "short", day: "numeric", month: "short" })).join(", ")}</span>
          </p>
        </>
      )}
    </Card>
  );
}

function Month({ m, term, marks, holidays, today }: { m: string; term: Term; marks: Map<string, string>; holidays: Map<string, string>; today: string }) {
  const first = `${m}-01`, last = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).getUTCDate();
  const days = Array.from({ length: last }, (_, i) => `${m}-${String(i + 1).padStart(2, "0")}`).filter((d) => !isWeekend(d));
  const lead = Math.min(new Date(first + "T12:00:00Z").getUTCDay() || 7, 6) - 1;
  const tone: Record<string, string> = { P: "bg-success-soft text-success", L: "bg-warning-soft font-bold text-warning", A: "bg-danger font-bold text-white", "-": "border border-dashed border-border-strong text-muted-foreground", H: "bg-muted text-faint", ".": "text-faint" };
  return (
    <div>
      <p className="mb-1.5 text-[13.5px] font-semibold">{fmt(first, { month: "long" })}</p>
      <div className="grid grid-cols-5 gap-1 text-center text-[13px]" data-nums="">
        {Array.from({ length: lead % 5 }, (_, i) => <span key={i} />)}
        {days.map((d) => {
          const l = letter(d, marks.get(d), term, holidays, today);
          const say = l === "H" ? holidays.get(d) ?? "" : MARK[l].say;
          return <span key={d} title={say} className={`flex h-8 items-center justify-center rounded ${tone[l]}`}>{Number(d.slice(8))}{say && <span className="sr-only">: {say}</span>}</span>;
        })}
      </div>
    </div>
  );
}
