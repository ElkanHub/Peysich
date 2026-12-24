import { and, eq, gte, lte } from "drizzle-orm";
import { ChevronRight } from "lucide-react";
import { db } from "@/db";
import { leaveRequests } from "@/db/schema";
import type { Structure } from "@/core/academics";
import { scoreSheetStatus } from "@/core/term-plan";
import { Card, Row, RowList } from "@/ui/kit";
import { SoftLink } from "@/ui/soft-link";
import { cn } from "@/lib/utils";
import { share, sum } from "@/modules/analytics/math";
import { Headline, Panelled, pc, type View } from "./bits";

/** Is the daily work of teaching getting done, and is it shared fairly. It counts
 *  work, not children's marks: results depend on the class a teacher was given, so
 *  they are shown by class and subject under Scores and never as a league table. */
export async function Teachers({ v, S }: { v: View; S: Structure }) {
  const { f } = v, to = f.term.endsAt;
  const [status, leave] = await Promise.all([
    f.started ? scoreSheetStatus(v.school.id, f.term.id) : null,
    db.select({ s: leaveRequests.staffId, a: leaveRequests.fromDate, b: leaveRequests.toDate }).from(leaveRequests)
      .where(and(eq(leaveRequests.schoolId, v.school.id), eq(leaveRequests.status, "approved"), lte(leaveRequests.fromDate, to), gte(leaveRequests.toDate, f.term.startsAt))),
  ]);
  // nobody is behind before the exam: a sheet is only "missing" once some have come in
  const sheets = status && status.missing.length < status.sheets.length ? status : null;
  const ids = new Set(f.classes.map((c) => c.id)), filled = new Set(f.kids.map((k) => k.classId));
  const T = new Map<string, { id: string; name: string; reg: { due: number; done: number; names: string[] } | null; due: number; missing: number; lessons: number; homework: number; away: number }>();
  const get = (id: string | null) => {
    const s = id && S.staffById.get(id); if (!s || s.status === "left") return null;
    if (!T.has(s.id)) T.set(s.id, { id: s.id, name: s.name, reg: null, due: 0, missing: 0, lessons: 0, homework: 0, away: 0 });
    return T.get(s.id)!;
  };
  for (const c of f.classes) if (filled.has(c.id)) {
    const t = get(c.teacherId), days = new Set(f.days.filter((d) => d.classId === c.id).map((d) => d.date));
    if (t) { t.reg ??= { due: 0, done: 0, names: [] }; t.reg.due += f.registerDays.length; t.reg.done += f.registerDays.filter((d) => days.has(d)).length; t.reg.names.push(c.name); }
  }
  for (const s of sheets?.sheets ?? []) if (ids.has(s.classId)) { const t = get(s.teacherId); if (t) t.due++; }
  for (const s of sheets?.missing ?? []) if (ids.has(s.classId)) { const t = get(s.teacherId); if (t) t.missing++; }
  for (const e of S.entries) if (ids.has(e.classId)) { const t = get(S.teacherFor(e.classId, e.subjectId, e.teacherId)); if (t) t.lessons++; }
  for (const h of f.homework) { const t = get(S.teacherFor(h.classId, h.subjectId)); if (t) t.homework += h.n; }
  for (const l of leave) { const t = T.get(l.s); if (t) for (const d of f.registerDays) if (d >= l.a && d <= l.b) t.away++; }

  const all = [...T.values()], behindReg = (t: (typeof all)[number]) => (t.reg ? t.reg.due - t.reg.done : 0);
  const taught = all.filter((t) => t.lessons), usual = taught.length ? sum(taught, (t) => t.lessons) / taught.length : 0;
  const heavy = (t: (typeof all)[number]) => usual > 0 && t.lessons >= usual * 1.3 && t.lessons - usual >= 4;
  const lists: Record<string, typeof all> = {
    all, reg: all.filter((t) => behindReg(t) >= 2), scores: all.filter((t) => t.missing), heavy: all.filter(heavy), nohw: all.filter((t) => t.lessons && !t.homework),
  };
  const list = v.list in lists ? v.list : "all";
  const regDue = sum(all, (t) => t.reg?.due ?? 0), regDone = sum(all, (t) => t.reg?.done ?? 0), due = sum(all, (t) => t.due), miss = sum(all, (t) => t.missing);
  const rows = lists[list].sort((a, b) => list === "heavy" ? b.lessons - a.lessons : (behindReg(b) * 2 + b.missing) - (behindReg(a) * 2 + a.missing) || a.name.localeCompare(b.name));
  const chips: [string, string][] = [["all", "Everyone"], ["reg", "Registers behind"], ...(sheets ? [["scores", "Scores missing"] as [string, string]] : []), ["heavy", "Most lessons"], ["nohw", "No homework set"]];

  return (
    <>
      <Panelled title="Registers marked" sub="Out of every school day this term, up to yesterday">
        <Headline value={pc(share(regDone, regDue))} label={regDue ? `${regDone} of ${regDue} registers` : "No registers yet"}
          aside={<dl className="flex flex-wrap gap-x-6 gap-y-2 text-[14px]" data-nums="">{sheets && due > 0 && <div><dt className="text-muted-foreground">Exam scores in</dt><dd className="text-[19px] font-semibold">{due - miss} of {due}</dd></div>}{usual > 0 && <div><dt className="text-muted-foreground">Usual lessons a week</dt><dd className="text-[19px] font-semibold">{Math.round(usual)}</dd></div>}<div><dt className="text-muted-foreground">Homework set</dt><dd className="text-[19px] font-semibold">{sum(f.homework, (h) => h.n)}</dd></div></dl>} />
      </Panelled>
      <nav aria-label="Which teachers" className="chip-row mb-3 flex flex-wrap gap-2">
        {chips.map(([k, l]) => <SoftLink key={k} href={v.go({ l: k })} aria-current={k === list ? "true" : undefined} className={cn("inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-[14px] font-medium", k === list ? "border-transparent bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted")}>{l} <span className="opacity-75" data-nums="">{lists[k].length}</span></SoftLink>)}
      </nav>
      {rows.length ? <RowList>{rows.map((t) => {
        const bad = [behindReg(t) >= 1 && `${behindReg(t)} register${behindReg(t) === 1 ? "" : "s"} not marked`, t.missing > 0 && `${t.missing} of ${t.due} exam scores missing`].filter(Boolean);
        const facts = [t.lessons > 0 && `${t.lessons} lessons a week${heavy(t) ? ", well above the usual" : ""}`, t.homework ? `${t.homework} homework set` : "no homework set", t.away > 0 && `${t.away} days on leave`].filter(Boolean);
        return <Row key={t.id} href={`/staff/${t.id}`} title={t.name} trailing={<ChevronRight size={16} className="text-faint" aria-hidden />}
          sub={<span className="block whitespace-normal leading-snug" data-nums="">{bad.length > 0 ? <span className="block font-medium text-danger">{bad.join(", ")}</span> : <span className="block text-success">{t.reg || t.due ? "Up to date" : ""}</span>}{t.reg && <>{t.reg.names.join(", ")} class teacher · </>}{facts.join(" · ")}</span>} />;
      })}</RowList> : <Card className="text-[15px] text-muted-foreground">{list === "all" ? "No teacher has a class or a subject yet. Choose them under Staff, Who teaches what." : "Nobody."}</Card>}
      <p className="mt-4 text-[14px] text-muted-foreground">This page counts work done, not children&apos;s marks. To see results by class and subject, with the teacher&apos;s name, open Scores.</p>
    </>
  );
}
