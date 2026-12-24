/* The analytics sums, pure and tested (pnpm run check:analytics). Everything
 * is added up from ONE record per child, so a figure for the school, a class
 * or a list of names can never disagree: they are the same children. */

export type Kid = {
  id: string; name: string; classId: string; sex: string; status: string;
  /** the register: days marked, missed, late; the last day they were in */
  days: number; absent: number; late: number; lastIn: string | null;
  /** days in a row missed, up to today (0 for a past term) */
  streak: number;
  /** the bill: null when none was made. `brought` is old debt inside `billed` */
  billed: number | null; brought: number; paid: number; due: string | null;
  /** subject id → percent of the marks entered so far */
  marks: Map<string, number>;
};
export type DayRow = { classId: string; date: string; n: number; absent: number; late: number };

export const PASS = 50;
/** One day in ten: the line health and education offices use for "often away". */
export const OFTEN = 0.1;
export const MIN_DAYS = 10;

export const share = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null);
export const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
export const sum = <T>(v: T[], f: (x: T) => number) => v.reduce((a, x) => a + f(x), 0);
export const r1 = (v: number) => Math.round(v * 10) / 10;

/** A child's average over the subjects marked so far. */
export const avgOf = (k: Kid) => mean([...k.marks.values()]);
export const owes = (k: Kid) => (k.billed === null ? 0 : Math.max(0, k.billed - k.paid));

export const oftenAway = (k: Kid) => k.days >= MIN_DAYS && k.absent / k.days >= OFTEN;
export const oftenLate = (k: Kid) => k.days >= MIN_DAYS && k.late / k.days >= OFTEN;
export type PayState = "full" | "part" | "none" | "nobill";
export const payState = (k: Kid): PayState =>
  k.billed === null ? "nobill" : k.billed <= k.paid ? "full" : k.paid > 0 ? "part" : "none";

/** Share of child-days spent in school. Late counts as in. */
export const inSchool = (rows: { n?: number; days?: number; absent: number }[]) => {
  const n = sum(rows, (r) => r.n ?? r.days ?? 0);
  return share(n - sum(rows, (r) => r.absent), n);
};
export const schoolAvg = (kids: Kid[]) => mean(kids.map(avgOf).filter((v): v is number => v !== null));
export const passShare = (kids: Kid[]) => {
  const v = kids.map(avgOf).filter((x): x is number => x !== null);
  return share(v.filter((x) => x >= PASS).length, v.length);
};
export const collected = (kids: Kid[]) => {
  const b = kids.filter((k) => k.billed !== null);
  // paying more than the bill does not pay for somebody else's
  return share(sum(b, (k) => Math.min(k.paid, k.billed!)), sum(b, (k) => k.billed!));
};

/** Which week of the term a date is in, 0 for the first (weeks start on Monday). */
export function weekOf(start: string, iso: string) {
  const mon = (d: string) => { const t = Date.parse(d + "T00:00:00Z"); return t - ((new Date(t).getUTCDay() + 6) % 7) * 864e5; };
  return Math.round((mon(iso) - mon(start)) / (7 * 864e5));
}

/** Share in school for each week; a week with no register is a gap, not a zero. */
export function byWeek(rows: DayRow[], start: string): (number | null)[] {
  const w: { n: number; absent: number }[] = [];
  for (const r of rows) {
    const i = weekOf(start, r.date);
    if (i < 0) continue;
    w[i] ??= { n: 0, absent: 0 };
    w[i].n += r.n; w[i].absent += r.absent;
  }
  return Array.from(w, (x) => (x ? inSchool([x]) : null));
}
/** Share of child-days missed on each weekday, Monday first. */
export const byWeekday = (rows: DayRow[]) =>
  [1, 2, 3, 4, 5].map((d) => {
    const r = rows.filter((x) => new Date(x.date + "T12:00:00Z").getUTCDay() === d);
    return share(sum(r, (x) => x.absent), sum(r, (x) => x.n));
  });

/** Money in by the end of each week, as a share of everything billed. Money that
 *  came before the first day (paid early) counts in week one. */
export function paidByWeek(pays: { pesewas: number; date: string }[], billed: number, start: string, weeks: number): (number | null)[] {
  const w = Array.from({ length: Math.max(1, weeks) }, () => 0);
  for (const p of pays) { const i = Math.max(0, weekOf(start, p.date)); if (i < w.length) w[i] += p.pesewas; }
  let run = 0;
  return w.map((v) => { run += v; return share(Math.min(run, billed), billed); });
}

/** What is wrong for one child, in words, worst first. Two or more reasons is
 *  where a talk with the family is worth most. */
export function reasons(k: Kid, before?: Kid): string[] {
  const out: string[] = [], avg = avgOf(k), was = before ? avgOf(before) : null;
  if (k.streak >= 3) out.push(`away ${k.streak} days in a row`);
  if (oftenAway(k)) out.push(`missed ${k.absent} of ${k.days} days`);
  if (avg !== null && avg < PASS) out.push(`average ${Math.round(avg)}%`);
  if (avg !== null && was !== null && was - avg >= 10) out.push(`down ${Math.round(was - avg)} points since last term`);
  if (payState(k) === "none") out.push("nothing paid yet");
  return out;
}

/** Every class and subject pair with enough marks to mean something. */
export function cells(kids: Kid[], min = 5) {
  const m = new Map<string, { classId: string; subjectId: string; v: number[] }>();
  for (const k of kids) for (const [s, v] of k.marks) {
    const key = `${k.classId}:${s}`;
    if (!m.has(key)) m.set(key, { classId: k.classId, subjectId: s, v: [] });
    m.get(key)!.v.push(v);
  }
  return [...m.values()].filter((c) => c.v.length >= min)
    .map((c) => ({ classId: c.classId, subjectId: c.subjectId, n: c.v.length, avg: mean(c.v)!, pass: share(c.v.filter((x) => x >= PASS).length, c.v.length)! }));
}
