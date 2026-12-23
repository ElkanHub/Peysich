import { addIsoDays, isWeekend, mondayOf, termWeeks } from "./calendar";

/* ─────────────────────────────────────────────────────────────────────────
 * The term plan, pure half: no database, safe anywhere, tested by
 * `pnpm run check:plan`. The plan is a handful of key dates; from them and
 * today's date comes the PHASE of the term, and from the phase comes what
 * Home asks of people. Nothing asks for exam scores in week 2.
 *   opening → teaching → (midterm) → teaching → exams → closing → ended → closed
 * ──────────────────────────────────────────────────────────────────────── */

export const PLAN_KINDS = ["pta", "midterm", "exams", "scores_due", "reports_due"] as const;
export type PlanKind = typeof PLAN_KINDS[number];
export type PlanDate = { kind: PlanKind; startsOn: string; endsOn: string };
export type TermLike = { name: string; startsAt: string; endsAt: string; state: "upcoming" | "open" | "ended" | "closed" };

export const PLAN_WORDS: Record<PlanKind, { label: string; range: boolean; what: string }> = {
  pta: { label: "PTA meeting", range: false, what: "Shown to parents and staff on the calendar and Home." },
  midterm: { label: "Mid-term break", range: true, what: "No registers on these days, and no reminders about them." },
  exams: { label: "Exams", range: true, what: "From the first day, Home starts asking for score sheets." },
  scores_due: { label: "Scores due", range: false, what: "Teachers with missing sheets are reminded 2 days before." },
  reports_due: { label: "Report cards out", range: false, what: "Home asks for report cards until they are sent." },
};

export type Phase = "upcoming" | "opening" | "teaching" | "midterm" | "exams" | "closing" | "ended" | "overdue" | "closed";
/** Kept in step with core/terms.ts CORRECTION_DAYS (terms.ts imports it from here). */
export const CORRECTION_DAYS = 21;

const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
export const fmtKey = (iso: string) =>
  new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

const get = (plan: PlanDate[], k: PlanKind) => plan.find((p) => p.kind === k);

/** The last school day on or before a date, never before `floor`. */
function schoolDayBack(iso: string, floor: string, off: (d: string) => boolean) {
  let d = iso;
  while (d > floor && (isWeekend(d) || off(d))) d = addIsoDays(d, -1);
  return d;
}

/** When exams are taken to start when the school has not said. */
export function examStart(term: Pick<TermLike, "startsAt" | "endsAt">, plan: PlanDate[]) {
  const set = get(plan, "exams");
  if (set) return set.startsOn;
  const w = termWeeks(term);
  const m = w[Math.max(0, w.length - 2)].monday;
  return m < term.startsAt ? term.startsAt : m;
}

/** A sensible plan for a term, for the head to adjust: PTA on the third
 *  Friday, a break from Thursday to Monday around the middle, exams in the
 *  last week but one, scores two or three days later, report cards on the last
 *  school day. A term shorter than eight weeks gets no break. */
export function suggestPlan(term: Pick<TermLike, "startsAt" | "endsAt">, off: (d: string) => boolean = () => false): PlanDate[] {
  const w = termWeeks(term);
  const clamp = (d: string) => schoolDayBack(d > term.endsAt ? term.endsAt : d < term.startsAt ? term.startsAt : d, term.startsAt, off);
  const out: PlanDate[] = [];
  const day = (kind: PlanKind, d: string) => out.push({ kind, startsOn: clamp(d), endsOn: clamp(d) });
  if (w.length >= 8) {
    day("pta", addIsoDays(w[2].monday, 4));
    const mid = w[Math.floor(w.length / 2) - 1];
    out.push({ kind: "midterm", startsOn: addIsoDays(mid.monday, 3), endsOn: addIsoDays(mid.monday, 7) });
  }
  const ex = examStart(term, []);
  let first = ex; // a holiday on the Monday (Easter) moves the first paper, not the week
  while (first < addIsoDays(mondayOf(ex), 4) && first < term.endsAt && off(first)) first = addIsoDays(first, 1);
  const last = clamp(addIsoDays(mondayOf(ex), 4));
  out.push({ kind: "exams", startsOn: first > last ? last : first, endsOn: last });
  day("scores_due", addIsoDays(mondayOf(ex), 9));
  day("reports_due", term.endsAt);
  return out;
}

/** Why a plan cannot be saved (or no longer fits its term); "" when it is fine. */
export function planProblem(term: Pick<TermLike, "name" | "startsAt" | "endsAt">, plan: PlanDate[]): string {
  for (const p of plan) {
    const n = PLAN_WORDS[p.kind].label;
    if (p.endsOn < p.startsOn) return `${n}: the last day is before the first day.`;
    if (p.startsOn < term.startsAt || p.endsOn > term.endsAt)
      return `${n} must fall inside ${term.name} (${fmtKey(term.startsAt)} to ${fmtKey(term.endsAt)}).`;
  }
  const mid = get(plan, "midterm"), ex = get(plan, "exams"), sc = get(plan, "scores_due"), rp = get(plan, "reports_due");
  if (mid && ex && mid.startsOn <= ex.endsOn && ex.startsOn <= mid.endsOn) return "Exams and the mid-term break overlap.";
  if (ex && sc && sc.startsOn < ex.startsOn) return "Scores cannot be due before exams start.";
  if (sc && rp && rp.startsOn < sc.startsOn) return "Report cards cannot go out before scores are due.";
  return "";
}

/** Where a term stands today. */
export function termPhase(term: TermLike, plan: PlanDate[], today: string): Phase {
  if (term.state === "closed") return "closed";
  if (term.state === "upcoming") return "upcoming";
  if (term.state === "ended") return days(term.endsAt, today) > CORRECTION_DAYS ? "overdue" : "ended";
  const mid = get(plan, "midterm");
  if (mid && today >= mid.startsOn && today <= mid.endsOn) return "midterm";
  const ex = examStart(term, plan);
  const exEnd = get(plan, "exams")?.endsOn ?? addIsoDays(mondayOf(ex), 4);
  if (today >= ex) return today <= exEnd ? "exams" : "closing";
  return days(mondayOf(term.startsAt), today) < 14 ? "opening" : "teaching";
}

export type Upcoming = { label: string; date: string; inDays: number; now: boolean; /** runs over several days */ range: boolean };

/** The key dates still ahead (or happening now), soonest first. */
export function upcoming(term: TermLike, plan: PlanDate[], today: string, next?: { name: string; startsAt: string } | null): Upcoming[] {
  const rows: { label: string; from: string; to: string }[] = [];
  if (term.state === "upcoming") rows.push({ label: `${term.name} starts`, from: term.startsAt, to: term.startsAt });
  if (term.state === "open" || term.state === "upcoming") {
    for (const p of plan) rows.push({ label: PLAN_WORDS[p.kind].label, from: p.startsOn, to: p.endsOn });
    rows.push({ label: `Last day of ${term.name}`, from: term.endsAt, to: term.endsAt });
  }
  if (next) rows.push({ label: `${next.name} starts`, from: next.startsAt, to: next.startsAt });
  return rows.filter((r) => r.to >= today).sort((a, b) => a.from.localeCompare(b.from))
    .map((r) => ({ label: r.label, date: r.from, inDays: Math.max(0, days(today, r.from)), now: r.from <= today, range: r.to > r.from }));
}
export const inWords = (u: Upcoming) => u.now ? u.range ? "on now" : "today" : u.inDays === 1 ? "tomorrow" : `in ${u.inDays} days`;

export type Facts = {
  schoolDay: boolean;           // Mon–Fri, not a holiday, not in the break
  registersUnmarked: number;
  students: number; bills: number;
  overdueCount: number; overduePesewas: number;
  sheetsMissing: number; sheets: number;
  reportsOut: number;
  /** the next term already has its plan */
  nextPlanned?: boolean;
  /** every term of the year is closed and the children have not moved up */
  yearToClose?: boolean;
};
export type Need = { key: string; what: string; why: string; go: string; href: string };

const cedis = (p: number) => `GHS ${(p / 100).toLocaleString("en-GB")}`;
const s = (n: number) => (n === 1 ? "" : "s");

/** What the head must act on TODAY, most urgent first — only what this point
 *  of the term calls for. */
export function needsToday(term: TermLike | null, plan: PlanDate[], today: string, f: Facts,
  next: { name: string; startsAt: string } | null): Need[] {
  if (!term) return [];
  const phase = termPhase(term, plan, today);
  const out: Need[] = [];
  const add = (key: string, what: string, why: string, go: string, href: string) => out.push({ key, what, why, go, href });
  const fees = () => {
    if (f.overdueCount > 0) add("fees", `${cedis(f.overduePesewas)} past the due date`,
      `${f.overdueCount} bill${s(f.overdueCount)} should have been paid by now.`, "Send reminders", "/fees?tab=reminders");
  };
  const bills = (name: string) => {
    if (f.students > 0 && f.bills === 0) add("bills", `No bills for ${name} yet`, "Parents cannot pay until the bills are made.", "Make the bills", "/fees/setup");
  };
  const planIt = () => {
    const bad = planProblem(term, plan);
    if (!plan.length) add("plan", `Plan ${term.name}`, "Set the mid-term break, exams and when scores are due. We have suggested dates.", "Check the dates", "/calendar/plan");
    else if (bad) add("plan", "The term plan needs a look", bad, "Fix the dates", "/calendar/plan");
  };

  if (phase === "upcoming") { planIt(); return out; }
  if (phase === "closed") {
    if (f.yearToClose || !next) add("year", "Move the children up", "Every term of the year is closed. Move the classes up before the new year starts.", "Close the year", "/settings/promotion");
    if (next && !f.nextPlanned) add("next", `${next.name} starts ${fmtKey(next.startsAt)}`, "It opens by itself that morning. Set its dates and fees before then.", "Plan it", "/calendar/plan");
    return out;
  }
  if (phase === "ended" || phase === "overdue") {
    const left = CORRECTION_DAYS - days(term.endsAt, today);
    if (f.sheetsMissing > 0 && phase === "ended") add("scores", `${f.sheetsMissing} score sheet${s(f.sheetsMissing)} still missing`,
      `Corrections close in ${left} day${s(left)}.`, "See which ones", "/assessment/matrix");
    if (f.reportsOut === 0 && f.students > 0 && phase === "ended") add("reports", "Report cards have not gone out", `Send them before you close ${term.name}.`, "Send them", "/reports");
    add("close", `Close ${term.name}`, phase === "overdue"
      ? `It ended ${days(term.endsAt, today)} days ago and nothing more can be recorded. Closing puts it in Archives.`
      : `It ended ${fmtKey(term.endsAt)}. When everything is in, close it and it goes to Archives.`, "How to close", "/#term");
    fees();
    return out;
  }

  if (f.schoolDay && f.registersUnmarked > 0) add("registers", `${f.registersUnmarked} register${s(f.registersUnmarked)} not marked`,
    "Parents of absent children are not told until the register is saved.", "Remind the teachers", "/attendance");
  planIt();
  bills(term.name);
  if (phase === "exams" || phase === "closing") {
    const due = get(plan, "scores_due")?.startsOn;
    const late = !!due && today > due;
    if (f.sheetsMissing > 0) add("scores",
      late ? `Scores are late: ${f.sheetsMissing} sheet${s(f.sheetsMissing)} missing` : `${f.sheetsMissing} of ${f.sheets} score sheets to come`,
      due ? late ? `They were due ${fmtKey(due)}. Report cards wait for them.` : `Due ${fmtKey(due)}.` : "Report cards wait for them.",
      "See which ones", "/assessment/matrix");
    const out_ = get(plan, "reports_due")?.startsOn ?? term.endsAt;
    if (f.reportsOut === 0 && f.students > 0 && days(today, out_) <= 3) add("reports", today > out_ ? "Report cards are late" : today === out_ ? "Report cards go out today" : "Report cards go out soon",
      `Planned for ${fmtKey(out_)}.`, "Get them ready", "/reports");
  }
  fees();
  // late scores outrank everything but today's registers
  return out.sort((a, b) => rank(a, today, plan) - rank(b, today, plan));
}
const rank = (n: Need, today: string, plan: PlanDate[]) => {
  const due = get(plan, "scores_due")?.startsOn;
  return n.key === "registers" ? 0 : n.key === "scores" && due && today > due ? 1 : n.key === "reports" ? 2 : 3;
};

/** One line under the greeting: what this part of the term is about. */
export function phaseLine(term: TermLike, plan: PlanDate[], today: string, next?: { name: string; startsAt: string } | null, admin = true): string {
  const phase = termPhase(term, plan, today);
  if (!admin) { // closing, bills and dates are the head's; a teacher reads their own part
    if (phase === "upcoming") return `${term.name} starts ${fmtKey(term.startsAt)}.`;
    if (phase === "opening") return "The first weeks: settle the class and mark the register every morning.";
    if (phase === "closing") return "The last days: finish your scores so report cards can go out.";
    if (phase === "ended") return `${term.name} is over. Finish any scores still missing.`;
    if (phase === "overdue") return next ? `School is on vacation. ${next.name} starts ${fmtKey(next.startsAt)}.` : "School is on vacation.";
  }
  switch (phase) {
    case "upcoming": return `${term.name} starts ${fmtKey(term.startsAt)}. Get the dates, classes and fees ready.`;
    case "opening": return "The first weeks: admissions, class lists and bills.";
    case "teaching": return "Teaching weeks: registers, homework and class tests.";
    case "midterm": return `Mid-term break until ${fmtKey(get(plan, "midterm")!.endsOn)}. Nothing is due.`;
    case "exams": return "Exam week. Scores come in as papers are marked.";
    case "closing": return "The last days: finish scores, then send the report cards.";
    case "ended": return `${term.name} is over. Finish corrections, then close it.`;
    case "overdue": return `${term.name} should be closed by now.`;
    case "closed": return next ? `School is on vacation. ${next.name} starts ${fmtKey(next.startsAt)}.` : `${term.name} is closed and in Archives.`;
  }
}

/** Reminders the daily sweep sends teachers today — free channels only. */
export type PlanReminder = { to: "missing" | "teachers"; text: string };
export function planReminders(term: TermLike, plan: PlanDate[], today: string): PlanReminder[] {
  if (term.state !== "open" && term.state !== "ended") return [];
  const out: PlanReminder[] = [];
  const mid = get(plan, "midterm"), ex = get(plan, "exams"), sc = get(plan, "scores_due");
  if (mid && days(today, mid.startsOn) === 1) out.push({ to: "teachers", text: `Mid-term break starts tomorrow and runs to ${fmtKey(mid.endsOn)}. There are no registers to mark.` });
  if (ex && days(today, ex.startsOn) === 3) out.push({ to: "teachers", text: `Exams start on ${fmtKey(ex.startsOn)}.${sc ? ` Scores are due by ${fmtKey(sc.startsOn)}.` : ""}` });
  if (sc && days(today, sc.startsOn) === 2) out.push({ to: "missing", text: `Your scores are due by ${fmtKey(sc.startsOn)} and some sheets are not finished.` });
  if (sc && days(sc.startsOn, today) === 1) out.push({ to: "missing", text: `Your scores were due yesterday and some sheets are not finished. Please enter them today.` });
  return out;
}

/** The ready-written message to parents about one date. */
export function parentText(kind: PlanKind | "vacation", term: TermLike, plan: PlanDate[], next?: { name: string; startsAt: string } | null): string {
  const p = kind === "vacation" ? null : get(plan, kind);
  switch (kind) {
    case "pta": return p ? `PTA meeting on ${fmtKey(p.startsOn)}. Every parent is invited.` : "";
    case "midterm": return p ? `Mid-term break is from ${fmtKey(p.startsOn)} to ${fmtKey(p.endsOn)}. School resumes on ${fmtKey(resumes(p.endsOn))}.` : "";
    case "exams": return p ? `${term.name} exams run from ${fmtKey(p.startsOn)} to ${fmtKey(p.endsOn)}. Please make sure your child is in school on time.` : "";
    case "reports_due": return p ? `${term.name} report cards will be ready on ${fmtKey(p.startsOn)}.` : "";
    case "vacation": return `School vacates on ${fmtKey(term.endsAt)}.${next ? ` ${next.name} begins on ${fmtKey(next.startsAt)}.` : ""}`;
    default: return "";
  }
}
export function resumes(endsOn: string) {
  let d = addIsoDays(endsOn, 1);
  while (isWeekend(d)) d = addIsoDays(d, 1);
  return d;
}

/** Three terms with a holiday between them, Monday to Friday, from a year's
 *  first and last day: two and a half weeks at each gap. */
export function splitYear(startsAt: string, endsAt: string) {
  const span = days(startsAt, endsAt) + 1, gap = span > 200 ? 18 : 3;
  const len = Math.floor((span - gap * 2) / 3);
  return [0, 1, 2].map((i) => {
    let a = i === 0 ? startsAt : addIsoDays(startsAt, i * (len + gap));
    while (i > 0 && isWeekend(a)) a = addIsoDays(a, 1);
    let b = i === 2 ? endsAt : addIsoDays(startsAt, i * (len + gap) + len - 1);
    while (i < 2 && isWeekend(b)) b = addIsoDays(b, -1);
    return { name: `Term ${i + 1}`, startsAt: a, endsAt: b };
  });
}
