import { avgOf, byWeekday, cells, collected, inSchool, mean, oftenAway, owes, passShare, payState, schoolAvg, share, sum, type Kid } from "./math";
import type { Facts } from "./facts";

/** One thing worth knowing: what it is, how it compares, and where to look. */
export type Finding = { tone: "bad" | "watch" | "good"; area: "Attendance" | "Scores" | "Money"; text: string; more: string; go: Record<string, string>; weight: number };

export const cedis = (p: number) => `GHS ${Math.round(p / 100).toLocaleString("en-GB")}`;
const DAY = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const pts = (n: number) => `${Math.round(n)} point${Math.round(n) === 1 ? "" : "s"}`;
const kidsWord = (n: number) => `${n} ${n === 1 ? "child" : "children"}`;

/** What stands out, said in sentences. Each rule has a threshold big enough that
 *  an ordinary week says nothing: a list that always shouts is not read. */
export function findings(f: Facts, prev: Facts | null, subjectName: (id: string) => string, has: { fees: boolean; attendance: boolean; assessment: boolean }): Finding[] {
  const out: Finding[] = [], name = new Map(f.classes.map((c) => [c.id, c.name]));
  const of = (id: string) => f.kids.filter((k) => k.classId === id);
  const many = f.classes.length > 1;

  if (has.attendance) {
    const rate = inSchool(f.kids), was = prev && inSchool(prev.kids);
    const gone = f.kids.filter((k) => k.streak >= 3);
    if (gone.length) out.push({ tone: "bad", area: "Attendance", weight: 90 + gone.length, text: `${kidsWord(gone.length)} ${gone.length === 1 ? "has" : "have"} been away three days or more in a row`,
      more: `${gone.slice(0, 3).map((k) => k.name).join(", ")}${gone.length > 3 ? ` and ${gone.length - 3} more` : ""}. A call today often brings a child back.`, go: { s: "attendance", l: "gone" } });
    const often = f.kids.filter(oftenAway), p = share(often.length, f.kids.length) ?? 0;
    if (often.length && p >= 8) out.push({ tone: p >= 15 ? "bad" : "watch", area: "Attendance", weight: 40 + p, text: `${kidsWord(often.length)} miss one day in ten or more`,
      more: `That is ${Math.round(p)}% of the children${many ? ` here` : " in the class"}.`, go: { s: "attendance", l: "often" } });
    if (rate !== null && was !== null && Math.abs(rate - was) >= 1.5) out.push(rate < was
      ? { tone: "watch", area: "Attendance", weight: 45 + (was - rate) * 4, text: `Attendance is down ${pts(was - rate)} on last term`, more: `${Math.round(rate)}% in school, against ${Math.round(was)}%.`, go: { s: "attendance" } }
      : { tone: "good", area: "Attendance", weight: 10 + (rate - was), text: `Attendance is up ${pts(rate - was)} on last term`, more: `${Math.round(rate)}% in school, against ${Math.round(was)}%.`, go: { s: "attendance" } });
    if (many && rate !== null) {
      const low = f.classes.map((c) => ({ c, v: inSchool(of(c.id)) })).filter((x): x is typeof x & { v: number } => x.v !== null).sort((a, b) => a.v - b.v)[0];
      if (low && rate - low.v >= 2.5) out.push({ tone: "watch", area: "Attendance", weight: 40 + (rate - low.v) * 3, text: `${low.c.name} has the lowest attendance`, more: `${Math.round(low.v)}% in school, against ${Math.round(rate)}% for everyone.`, go: { s: "attendance", c: low.c.id } });
    }
    const wd = byWeekday(f.days), known = wd.filter((v): v is number => v !== null);
    if (known.length >= 4) {
      const top = Math.max(...known), i = wd.indexOf(top), rest = mean(known.filter((v) => v !== top)) ?? top;
      if (top - rest >= 2 && top >= rest * 1.4) out.push({ tone: "watch", area: "Attendance", weight: 35 + (top - rest) * 3, text: `More children stay away on ${DAY[i]}s`, more: `${Math.round(top)}% missed, against ${Math.round(rest)}% on other days.`, go: { s: "attendance", by: "day" } });
    }
  }

  if (has.assessment) {
    const avg = schoolAvg(f.kids), was = prev && schoolAvg(prev.kids);
    const cs = cells(f.kids), subjAvg = new Map<string, number>();
    for (const s of new Set(cs.map((c) => c.subjectId))) subjAvg.set(s, mean(f.kids.flatMap((k) => (k.marks.has(s) ? [k.marks.get(s)!] : [])))!);
    if (avg !== null) {
      const failing = cs.filter((c) => c.pass < 50).sort((a, b) => a.pass - b.pass);
      if (failing[0]) { const c = failing[0]; out.push({ tone: "bad", area: "Scores", weight: 70 + (50 - c.pass) / 2, text: `Most of ${name.get(c.classId)} are below 50 in ${subjectName(c.subjectId)}`,
        more: `${c.pass === 0 ? `None of the ${c.n} children pass` : `Only ${Math.round((c.pass / 100) * c.n)} of ${c.n} children pass`}; the class average is ${Math.round(c.avg)}%.${c.pass === 0 && c.n >= 10 ? " Check first that the sheet says the right “marked out of”." : ""}${failing.length > 1 ? ` ${failing.length - 1} more like it.` : ""}`, go: { s: "scores", c: c.classId, sub: c.subjectId } }); }
      const weak = [...subjAvg.entries()].sort((a, b) => a[1] - b[1])[0];
      if (weak && avg - weak[1] >= 5) out.push({ tone: "watch", area: "Scores", weight: 45 + (avg - weak[1]), text: `${subjectName(weak[0])} is the weakest subject`, more: `${Math.round(weak[1])}% on average, against ${Math.round(avg)}% over all subjects.`, go: { s: "scores", sub: weak[0] } });
      if (prev) {
        const old = new Map(prev.kids.map((k) => [k.id, avgOf(k)]));
        const fell = f.kids.filter((k) => { const a = avgOf(k), b = old.get(k.id); return a !== null && b != null && b - a >= 10; });
        if (fell.length) out.push({ tone: fell.length / f.kids.length >= 0.05 ? "bad" : "watch", area: "Scores", weight: 50 + Math.min(30, fell.length), text: `${kidsWord(fell.length)} dropped ten points or more since last term`, more: "A sudden drop usually has a reason at home or in class.", go: { s: "scores", l: "fell" } });
      }
      if (was !== null && Math.abs(avg - was) >= 2) out.push(avg < was
        ? { tone: "watch", area: "Scores", weight: 42 + (was - avg), text: `The average is down ${pts(was - avg)} on last term`, more: `${Math.round(avg)}%, against ${Math.round(was)}%.`, go: { s: "scores" } }
        : { tone: "good", area: "Scores", weight: 12, text: `The average is up ${pts(avg - was)} on last term`, more: `${Math.round(avg)}%, against ${Math.round(was)}%.`, go: { s: "scores" } });
      const ps = passShare(f.kids);
      if (ps !== null && ps >= 90) out.push({ tone: "good", area: "Scores", weight: 8, text: `${Math.round(ps)}% of children average 50 or more`, more: "Nine in ten or better.", go: { s: "scores" } });
    }
  }

  if (has.fees) {
    const here = f.kids.filter((k) => k.status === "active" || !f.live), none = here.filter((k) => payState(k) === "nobill");
    const billed = here.length - none.length, owed = sum(f.kids, owes);
    if (f.live && billed && none.length) out.push({ tone: "bad", area: "Money", weight: 75 + (none.length / here.length) * 20, text: `${kidsWord(none.length)} ${none.length === 1 ? "has" : "have"} no bill this term`, more: "Nobody can pay a bill that was never made.", go: { s: "money", l: "nobill" } });
    const zero = f.kids.filter((k) => payState(k) === "none");
    if (zero.length) out.push({ tone: zero.length / Math.max(1, billed) >= 0.15 ? "bad" : "watch", area: "Money", weight: 55 + (zero.length / Math.max(1, billed)) * 60, text: `${kidsWord(zero.length)} ${zero.length === 1 ? "has" : "have"} paid nothing`, more: `They owe ${cedis(sum(zero, owes))} between them.`, go: { s: "money", l: "none" } });
    if (many && owed > 0) {
      const top = f.classes.map((c) => ({ c, v: sum(of(c.id), owes), n: of(c.id).length })).sort((a, b) => b.v - a.v)[0], part = (top.v / owed) * 100, fair = (top.n / Math.max(1, f.kids.length)) * 100;
      if (part >= 15 && part >= fair * 1.5) out.push({ tone: "watch", area: "Money", weight: 40 + part / 2, text: `${top.c.name} owes ${Math.round(part)}% of all the debt`, more: `${cedis(top.v)} from one class.`, go: { s: "money", c: top.c.id } });
    }
    const old = sum(f.kids, (k) => Math.min(k.brought, owes(k)));
    if (owed > 0 && old / owed >= 0.25) out.push({ tone: "watch", area: "Money", weight: 44 + (old / owed) * 20, text: `${cedis(old)} of what is owed is from earlier terms`, more: `That is ${Math.round((old / owed) * 100)}% of the debt. Old debt is the hardest to collect.`, go: { s: "money", l: "old" } });
    const got = collected(f.kids);
    if (got !== null && got >= 90) out.push({ tone: "good", area: "Money", weight: 9, text: `${Math.round(got)}% of the fees billed are in`, more: `${cedis(owed)} is still to come.`, go: { s: "money" } });
  }
  const rank = { bad: 2, watch: 1, good: 0 };
  return out.sort((a, b) => rank[b.tone] - rank[a.tone] || b.weight - a.weight);
}

/** Children with more than one thing wrong, the most first. */
export function lookFirst(kids: Kid[], why: (k: Kid) => string[]) {
  return kids.filter((k) => k.status === "active").map((k) => ({ k, why: why(k) })).filter((x) => x.why.length >= 2)
    .sort((a, b) => b.why.length - a.why.length || (avgOf(a.k) ?? 101) - (avgOf(b.k) ?? 101));
}
