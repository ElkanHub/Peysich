import { X } from "lucide-react";
import { SoftLink } from "@/ui/soft-link";
import { cn } from "@/lib/utils";
import { PASS, avgOf, cells, mean, passShare, share, type Kid } from "@/modules/analytics/math";
import type { Structure } from "@/core/academics";
import { Bars, ByPick, Change, Columns, Headline, Names, Panelled, pc, type Bar, type View } from "./bits";

const BANDS: [string, number, number][] = [["0–29", 0, 30], ["30–39", 30, 40], ["40–49", 40, 50], ["50–59", 50, 60], ["60–69", 60, 70], ["70–79", 70, 80], ["80+", 80, 101]];
/** Number and tint together: the tint finds it, the number says it. */
const tint = (v: number) => (v < 50 ? "bg-danger-soft text-danger" : v < 60 ? "bg-warning-soft text-warning" : v < 80 ? "bg-muted" : "bg-success-soft text-success");

/** What is being learnt, where it is weak, and which children need help. With a
 *  subject chosen, every number is about that subject only. */
export function Scores({ v, S, sheets }: { v: View; S: Structure; sheets: { in: number; of: number } | null }) {
  const { f, prev, subject } = v;
  const mark = (k: Kid) => (subject ? k.marks.get(subject) ?? null : avgOf(k));
  const only = (ks: Kid[]) => ks.map(mark).filter((x): x is number => x !== null);
  const vals = only(f.kids), avg = mean(vals), old = prev ? only(prev.kids) : [], was = mean(old);
  const pass = share(vals.filter((x) => x >= PASS).length, vals.length);
  const before = new Map(prev?.kids.map((k) => [k.id, mark(k)]) ?? []);
  const moved = (k: Kid) => { const a = mark(k), b = before.get(k.id); return a === null || b === null || b === undefined ? null : a - b; };
  const lists: Record<string, Kid[]> = {
    help: f.kids.filter((k) => (mark(k) ?? 101) < PASS), fell: f.kids.filter((k) => (moved(k) ?? 0) <= -10),
    rose: f.kids.filter((k) => (moved(k) ?? 0) >= 10), top: f.kids.filter((k) => (mark(k) ?? 0) >= 80), all: f.kids.filter((k) => mark(k) !== null),
  };
  const list = v.list in lists ? v.list : "help";
  const cs = cells(f.kids, 1), subjects = [...new Set(cs.map((c) => c.subjectId))].sort((a, b) => v.subjectName(a).localeCompare(v.subjectName(b)));
  const by = v.by || (subject ? "class" : v.one ? "subject" : "class");
  const who = (c: string, s: string) => { const t = S.teacherFor(c, s); return t ? S.staffById.get(t)?.name : undefined; };
  const row = (key: string, label: string, ks: (number | null)[], prevKs: (number | null)[], extra: Partial<Bar>): Bar | null => {
    const x = ks.filter((n): n is number => n !== null); if (!x.length) return null;
    const m = mean(x)!, p = share(x.filter((n) => n >= PASS).length, x.length)!;
    return { key, label, v: m, show: pc(m), tone: m < PASS ? "danger" : "data", sub: `${pc(p)} have 50+`, note: <Change short now={m} was={mean(prevKs.filter((n): n is number => n !== null))} unit="%" />, ...extra };
  };
  const rows = (by === "subject"
    ? subjects.map((s) => row(s, v.subjectName(s), f.kids.map((k) => k.marks.get(s) ?? null), prev?.kids.map((k) => k.marks.get(s) ?? null) ?? [], { href: v.go({ sub: s, by: null, l: null, p: null }) }))
    : f.classes.map((c) => row(c.id, c.name, f.kids.filter((k) => k.classId === c.id).map(mark), prev?.kids.filter((k) => k.classId === c.id).map(mark) ?? [],
      { href: v.go({ c: c.id, by: null, l: null, p: null }), ...(subject && who(c.id, subject) ? { sub: `${who(c.id, subject)}, ${pc(share(only(f.kids.filter((k) => k.classId === c.id)).filter((n) => n >= PASS).length, only(f.kids.filter((k) => k.classId === c.id)).length))} have 50+` } : {}) })))
    .filter((r): r is Bar => r !== null).sort((a, b) => a.v! - b.v!);
  const cell = new Map(cs.map((c) => [`${c.classId}:${c.subjectId}`, c])), withMarks = f.classes.filter((c) => cs.some((x) => x.classId === c.id));
  const weakest = (k: Kid) => [...k.marks.entries()].filter(([, m]) => m < PASS).sort((a, b) => a[1] - b[1]).slice(0, 2).map(([s, m]) => `${v.subjectName(s)} ${Math.round(m)}`).join(", ");

  return (
    <>
      {subject && (
        <p className="mb-3"><SoftLink href={v.go({ sub: null, by: null, l: null, p: null })} className="inline-flex min-h-10 items-center gap-2 rounded-full bg-brand-container px-3.5 text-[14.5px] font-semibold text-on-brand-container">{v.subjectName(subject)} only <X size={15} aria-label="Show all subjects" /></SoftLink></p>
      )}
      <Panelled title={subject ? `${v.subjectName(subject)}${v.one ? ` in ${v.one.name}` : ""}` : "Average score"} sub={subject && v.one && who(v.one.id, subject) ? `Taught by ${who(v.one.id, subject)}` : "Only the tests and exams marked so far"}>
        <Headline value={pc(avg)} label={`average of ${vals.length} children`}
          aside={vals.length > 0 && <dl className="flex gap-6 text-[14px]" data-nums=""><div><dt className="text-muted-foreground">Have 50 or more</dt><dd className="text-[19px] font-semibold">{pc(subject ? pass : passShare(f.kids))}</dd></div>{sheets && !subject && <div><dt className="text-muted-foreground">Exam scores in</dt><dd className="text-[19px] font-semibold">{sheets.in} of {sheets.of}</dd></div>}</dl>}>
          <Change now={avg} was={was} unit="%" />
        </Headline>
        {vals.length > 0 ? <><p className="mb-3 text-[14px] text-muted-foreground">How many children are at each level</p><div className="pb-7"><Columns bins={BANDS.map(([label, a, b]) => { const n = vals.filter((x) => Math.round(x) >= a && Math.round(x) < b).length; return { label, v: n, show: String(n), tone: b <= PASS ? "danger" : "data" }; })} /></div></>
          : <p className="text-[15px] text-muted-foreground">This fills in as teachers enter tests and exams under Scores.</p>}
      </Panelled>

      {vals.length > 0 && !(subject && v.one) && <Panelled title="Where it is weak" sub={by === "grid" ? "Each class in each subject. Tap a number to see the children behind it." : "The lowest is first. Tap one to look inside it."}>
        <ByPick active={by} href={(k) => v.go({ by: k })} options={[...(v.one ? [] : [["class", "Class"] as [string, string]]), ...(subject ? [] : [["subject", "Subject"] as [string, string]]), ...(subject || v.one ? [] : [["grid", "Class and subject"] as [string, string]])]} />
        {by === "grid" ? (
          <div className="-mx-1 overflow-x-auto px-1">
            <table className="border-separate border-spacing-1 text-[14px]">
              <thead><tr><th className="sticky left-0 z-[1] bg-card" />{subjects.map((s) => <th key={s} className="h-32 min-w-11 align-bottom font-medium"><SoftLink href={v.go({ sub: s, by: null, l: null })} className="mx-auto block max-h-32 overflow-hidden text-ellipsis whitespace-nowrap text-left text-[13px] text-muted-foreground hover:text-foreground [writing-mode:vertical-rl] rotate-180">{v.subjectName(s)}</SoftLink></th>)}</tr></thead>
              <tbody>{withMarks.map((c) => (
                <tr key={c.id}>
                  <th scope="row" className="sticky left-0 z-[1] whitespace-nowrap bg-card pr-2 text-left font-medium"><SoftLink href={v.go({ c: c.id, by: null, l: null })} className="hover:text-primary">{c.name}</SoftLink></th>
                  {subjects.map((s) => { const x = cell.get(`${c.id}:${s}`); return <td key={s} className="p-0">{x ? <SoftLink href={v.go({ c: c.id, sub: s, by: null, l: "all" })} title={`${c.name}, ${v.subjectName(s)}: ${pc(x.avg)}, ${pc(x.pass)} have 50 or more`} className={cn("flex h-11 min-w-11 items-center justify-center rounded-[4px] font-semibold hover:ring-2 hover:ring-border-strong", tint(Math.round(x.avg)))}>{Math.round(x.avg)}</SoftLink> : <span className="flex h-11 items-center justify-center text-faint">–</span>}</td>; })}
                </tr>))}</tbody>
            </table>
            <p className="mt-2 text-[13.5px] text-muted-foreground">Red is below 50, amber below 60, green 80 or more.</p>
          </div>
        ) : <Bars rows={rows} max={100} />}
      </Panelled>}

      {vals.length > 0 && <Names v={{ ...v, list }} title={subject ? `Children in ${v.subjectName(subject)}` : "Which children"} tab="performance"
        chips={[["help", "Below 50", lists.help.length], ...(prev ? [["fell", "Dropped 10 or more", lists.fell.length], ["rose", "Up 10 or more", lists.rose.length]] as [string, string, number][] : []), ["top", "80 or more", lists.top.length], ["all", "Everyone", lists.all.length]]}
        rows={lists[list].map((k) => ({ k })).sort((a, b) => list === "fell" ? moved(a.k)! - moved(b.k)! : list === "rose" ? moved(b.k)! - moved(a.k)! : list === "help" ? mark(a.k)! - mark(b.k)! : mark(b.k)! - mark(a.k)!)}
        line={({ k }) => list === "fell" || list === "rose" ? `${pc(before.get(k.id))} last term` : subject ? (before.get(k.id) != null ? `${pc(before.get(k.id))} last term` : "no mark last term") : (!subject && weakest(k)) || `${k.marks.size} subject${k.marks.size === 1 ? "" : "s"}`}
        end={({ k }) => list === "fell" || list === "rose" ? <>{pc(mark(k))} <span className={list === "fell" ? "text-danger" : "text-success"}>{list === "fell" ? "−" : "+"}{Math.round(Math.abs(moved(k)!))}</span></> : pc(mark(k))}
        none={{ help: "Nobody is below 50.", fell: "Nobody has dropped by ten points.", rose: "Nobody has gone up by ten points yet.", top: "Nobody is at 80 yet.", all: "No scores yet." }[list]!} />}
    </>
  );
}
