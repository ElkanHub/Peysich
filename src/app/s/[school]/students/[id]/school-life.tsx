import Link from "next/link";
import { and, eq, lte, sql } from "drizzle-orm";
import { ChevronDown } from "lucide-react";
import { db } from "@/db";
import { attendanceRecords, reportCards } from "@/db/schema";
import { schoolingOf } from "@/core/placement";
import { listTerms } from "@/core/terms";
import { Badge, Card, Empty } from "@/ui/kit";
import { rateTone } from "@/ui/marks";

const HOW: Record<string, string> = { repeated: "repeated the class", graduated: "finished here", transferred: "transferred", withdrawn: "withdrew", expelled: "expelled", completed: "completed" };

/** A child's whole time in the school, a year at a time, newest first: the
 *  class, and for each term the days in school, the average and the papers.
 *  One line per term, whether they came last week or six years ago. */
export async function SchoolLife({ schoolId, studentId, today }: { schoolId: string; studentId: string; today: string }) {
  const [years, terms, att, cards] = await Promise.all([
    schoolingOf(studentId), listTerms(schoolId),
    db.select({ t: attendanceRecords.termId, n: sql<number>`count(*)`, a: sql<number>`count(*) filter (where ${attendanceRecords.status} <> 'absent')` })
      .from(attendanceRecords).where(and(eq(attendanceRecords.schoolId, schoolId), eq(attendanceRecords.studentId, studentId), lte(attendanceRecords.date, today))).groupBy(attendanceRecords.termId),
    db.select({ t: reportCards.termId, published: reportCards.published, data: reportCards.data }).from(reportCards)
      .where(and(eq(reportCards.schoolId, schoolId), eq(reportCards.studentId, studentId))),
  ]);
  if (!years.length) return <Empty title="Not enrolled yet" hint="Use Enrol to place this child in a year and a class. Their record builds from there." />;
  const attOf = new Map(att.map((a) => [a.t, { n: Number(a.n), a: Number(a.a) }]));
  const cardOf = new Map(cards.map((c) => {
    const marked = c.data.subjects.filter((s) => !s.empty);
    return [c.t, { published: c.published, avg: marked.length ? Math.round(marked.reduce((x, s) => x + s.total, 0) / marked.length) : null }];
  }));
  // the averages in time order: the line above the years
  const line = [...terms].reverse().flatMap((t) => { const v = cardOf.get(t.id)?.avg; return v == null ? [] : [{ v, label: `${t.name}, ${t.year.name}` }]; });

  return (
    <div className="space-y-4">
      {line.length > 1 && <Average line={line} />}
      {years.map((y, i) => (
        <details key={y.yearId} open={i < 2} className="group">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-1 [&::-webkit-details-marker]:hidden">
            <span><b className="text-[16.5px] font-semibold" data-nums="">{y.year}</b><span className="ml-2.5 text-[15px] text-muted-foreground">{y.className}{HOW[y.status] ? `, ${HOW[y.status]}` : ""}</span></span>
            <ChevronDown size={17} className="shrink-0 text-faint transition-transform group-open:rotate-180" />
          </summary>
          <Card className="mt-1 divide-y divide-border p-0">
            {terms.filter((t) => t.yearId === y.yearId && t.state !== "upcoming").sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map((t) => {
              const a = attOf.get(t.id), c = cardOf.get(t.id), rate = a?.n ? Math.round((a.a / a.n) * 100) : null;
              return (
                <div key={t.id} className="grid grid-cols-[3.6rem_1fr_1fr_auto] items-center gap-x-3 px-4 py-2.5 sm:grid-cols-[5rem_8rem_8rem_1fr]">
                  <span className="text-[15px] font-semibold">{t.name}{t.state !== "closed" && <span className="block text-[12.5px] font-normal text-success">now</span>}</span>
                  <Link href={`/attendance/register?c=${y.classId}&t=${t.id}&s=${studentId}`} className="hover:underline">
                    <span className={`block text-[16px] font-bold leading-tight ${rateTone(rate)}`} data-nums="">{rate === null ? "—" : `${rate}%`}</span>
                    <span className="text-[12.5px] text-muted-foreground" data-nums="">{a?.n ? `${a.a}/${a.n} days` : "no register"}</span>
                  </Link>
                  <Link href={`/students/${studentId}/performance/${t.id}`} className="hover:underline">
                    <span className="block text-[16px] font-bold leading-tight" data-nums="">{c?.avg != null ? `${c.avg}%` : "Marks"}</span>
                    <span className="text-[12.5px] text-muted-foreground">{c?.avg != null ? "average" : "each test"}</span>
                  </Link>
                  {c ? <Link href={`/students/${studentId}/report/${t.id}`} className="inline-flex min-h-11 items-center justify-end gap-1.5 text-[14px] font-medium text-primary">{c.published ? "Report card" : <Badge>draft card</Badge>}</Link>
                    : <span className="text-right text-[14px] text-faint">No card</span>}
                </div>
              );
            })}
          </Card>
        </details>
      ))}
    </div>
  );
}

/** The averages over the years as one quiet line, first and last named. */
function Average({ line }: { line: { v: number; label: string }[] }) {
  const lo = Math.max(0, Math.min(...line.map((p) => p.v)) - 8), hi = Math.min(100, Math.max(...line.map((p) => p.v)) + 8), W = 600, H = 90;
  const x = (i: number) => (i / (line.length - 1)) * W, y = (v: number) => H - ((v - lo) / (hi - lo || 1)) * H;
  const first = line[0], last = line.at(-1)!, d = last.v - first.v;
  return (
    <Card>
      <h2 className="font-semibold">Average over the years</h2>
      <p className="mt-0.5 text-[14px] text-muted-foreground" data-nums="">{first.v}% in {first.label}, {last.v}% in {last.label}{d ? `. ${d > 0 ? "Up" : "Down"} ${Math.abs(d)}.` : "."}</p>
      <svg viewBox={`-6 -6 ${W + 12} ${H + 12}`} className="mt-3 h-24 w-full" preserveAspectRatio="none" role="img" aria-label={`Average from ${first.v}% to ${last.v}%`}>
        <polyline points={line.map((p, i) => `${x(i)},${y(p.v)}`).join(" ")} fill="none" stroke="var(--brand-text)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        {line.map((p, i) => <line key={i} x1={x(i)} x2={x(i)} y1={y(p.v)} y2={y(p.v)} stroke="var(--brand-text)" strokeWidth="8" strokeLinecap="round" vectorEffect="non-scaling-stroke"><title>{`${p.label}: ${p.v}%`}</title></line>)}
      </svg>
    </Card>
  );
}
