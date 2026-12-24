import { byWeek, byWeekday, inSchool, oftenAway, oftenLate, share, sum, type Kid } from "@/modules/analytics/math";
import { fmtDate } from "@/lib/day";
import { Bars, ByPick, Change, Columns, Headline, Names, Panelled, pc, type Bar, type View } from "./bits";
import { Trend } from "./trend";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"];

/** Is everybody coming, where are the gaps, and who should be called. */
export function Attendance({ v }: { v: View }) {
  const { f, prev } = v, rate = inSchool(f.kids), was = prev && inSchool(prev.kids);
  const n = sum(f.days, (d) => d.n), marked = new Set(f.days.map((d) => d.date)).size;
  const out = marked ? sum(f.days, (d) => d.absent) / marked : 0, late = share(sum(f.days, (d) => d.late), n);
  const weeks = byWeek(f.days, f.term.startsAt), old = prev?.days.length ? byWeek(prev.days, prev.term.startsAt) : null;
  const least = Math.min(...[...weeks, ...(old ?? [])].filter((x): x is number => x !== null), 90);
  const by = v.by || (v.one ? "day" : "class");
  const before = new Map(prev?.classes.map((c) => [c.id, inSchool(prev.kids.filter((k) => k.classId === c.id))]) ?? []);
  const lists: Record<string, Kid[]> = {
    gone: f.kids.filter((k) => k.streak >= 3), often: f.kids.filter(oftenAway), late: f.kids.filter(oftenLate),
    never: f.kids.filter((k) => k.days >= 10 && k.absent === 0),
  };
  const list = v.list in lists ? v.list : lists.gone.length ? "gone" : "often";
  // registers the class never marked: a gap here makes every number above it less sure
  const gaps = f.classes.filter((c) => f.kids.some((k) => k.classId === c.id)).map((c) => {
    const have = new Set(f.days.filter((d) => d.classId === c.id).map((d) => d.date));
    return { c, miss: f.registerDays.filter((d) => !have.has(d)) };
  }).filter((x) => x.miss.length).sort((a, b) => b.miss.length - a.miss.length);

  const sexes = [["Girls", "female"], ["Boys", "male"]] as const;
  const rows: Bar[] = by === "class"
    ? f.classes.map((c) => ({ c, r: f.kids.filter((k) => k.classId === c.id && k.days) })).filter((x) => x.r.length).map(({ c, r }) => {
      const v0 = inSchool(r)!; return { key: c.id, label: c.name, v: 100 - v0, show: `${(100 - v0).toFixed(1)}% missed`, sub: `${r.filter(oftenAway).length} often away`,
        note: <Change short now={v0} was={before.get(c.id)} unit="%" />, href: v.go({ c: c.id, by: null, l: null, p: null }) }; }).sort((a, b) => b.v - a.v)
    : sexes.map(([l, s]) => ({ l, k: f.kids.filter((k) => k.sex === s && k.days) })).filter((x) => x.k.length).map(({ l, k }) => {
      const v0 = inSchool(k)!; return { key: l, label: l, v: 100 - v0, show: `${(100 - v0).toFixed(1)}% missed`, sub: `${pc(v0)} in school, ${k.filter(oftenAway).length} of ${k.length} often away` }; });
  const wd = byWeekday(f.days), worst = Math.max(...wd.map((x) => x ?? 0));

  return (
    <>
      <Panelled title="Children in school" sub={f.live ? "Each week of this term so far" : `Each week of ${f.term.name}`}>
        <Headline value={pc(rate)} label="of school days attended"
          aside={n > 0 && <dl className="flex gap-6 text-[14px]" data-nums=""><div><dt className="text-muted-foreground">Away on a usual day</dt><dd className="text-[19px] font-semibold">{Math.round(out)}</dd></div><div><dt className="text-muted-foreground">Come late</dt><dd className="text-[19px] font-semibold">{late === null ? "—" : `${late.toFixed(1)}%`}</dd></div></dl>}>
          <Change now={rate} was={was} unit="%" />
        </Headline>
        <Trend now={weeks} before={old} lo={least < 60 ? 0 : least < 80 ? 50 : 80} hi={100} nowLabel={f.term.name} beforeLabel={prev?.term.name} what="Children in school" />
      </Panelled>

      {n > 0 && <Panelled title="Where days are missed" sub={by === "class" ? "The longest bar misses the most. Tap a class to look inside it. “Often” means one day in ten or more." : by === "day" ? "Share of children away on each day of the week." : "Do girls and boys come equally?"}>
        <ByPick active={by} href={(k) => v.go({ by: k })} options={[...(v.one ? [] : [["class", "Class"] as [string, string]]), ["day", "Day of the week"], ["sex", "Girls and boys"]]} />
        {by === "day" ? <div className="pb-7"><Columns bins={wd.map((x, i) => ({ label: DAYS[i], v: x, show: x === null ? "—" : `${x.toFixed(1)}%`, tone: x === worst && x > 0 ? "warning" : "data" }))} /></div> : <Bars rows={rows} />}
      </Panelled>}

      {n > 0 && <Names v={{ ...v, list }} title="Who to call" tab="academics"
        chips={[...(f.live ? [["gone", "Away 3 days or more now", lists.gone.length] as [string, string, number]] : []), ["often", "Often away", lists.often.length], ["late", "Often late", lists.late.length], ["never", "Never missed a day", lists.never.length]]}
        rows={lists[list].map((k) => ({ k })).sort((a, b) => list === "gone" ? b.k.streak - a.k.streak : list === "late" ? b.k.late - a.k.late : list === "never" ? a.k.name.localeCompare(b.k.name) : b.k.absent / b.k.days - a.k.absent / a.k.days)}
        line={({ k }) => list === "gone" ? (k.lastIn ? `last in school ${fmtDate(k.lastIn, { weekday: true })}` : "not in school yet this term") : list === "late" ? `late ${k.late} of ${k.days} days` : list === "never" ? `${k.days} days` : `missed ${k.absent} of ${k.days} days`}
        end={({ k }) => list === "gone" ? `${k.streak} days` : list === "late" ? pc(share(k.late, k.days)) : list === "never" ? "100%" : pc(share(k.absent, k.days))}
        none={{ gone: "Nobody has been away three days in a row.", often: "Nobody has missed one day in ten.", late: "Nobody is often late.", never: "Every child has missed at least one day." }[list]!} />}

      {gaps.length > 0 && <Panelled className="mt-6" title="Registers not marked" sub="These days are left out of every number on this page.">
        <Bars rows={gaps.slice(0, 12).map(({ c, miss }) => ({ key: c.id, label: c.name, v: miss.length, show: `${miss.length} day${miss.length === 1 ? "" : "s"}`, tone: "warning", sub: miss.length <= 4 ? miss.map((d) => fmtDate(d)).join(", ") : `${fmtDate(miss[0])} to ${fmtDate(miss.at(-1))}`, href: `/attendance/register?c=${c.id}&t=${f.term.id}` }))} max={f.registerDays.length} />
      </Panelled>}
    </>
  );
}
