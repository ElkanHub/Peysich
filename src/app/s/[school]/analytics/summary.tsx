import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Card, Row, RowList, SectionHead } from "@/ui/kit";
import { SoftLink } from "@/ui/soft-link";
import { avgOf, collected, inSchool, owes, reasons, schoolAvg, sum } from "@/modules/analytics/math";
import { cedis, findings, lookFirst } from "@/modules/analytics/insights";
import { cn } from "@/lib/utils";
import { Change, pc, type View } from "./bits";

const TONE = { bad: ["bg-danger", "Needs action"], watch: ["bg-warning", "Keep an eye on"], good: ["bg-success", "Going well"] } as const;

function Num({ href, label, value, children }: { href: string; label: string; value: string; children?: ReactNode }) {
  return (
    <SoftLink scroll href={href} className="flex flex-col bg-card p-4 transition-colors hover:bg-muted/50 md:rounded-lg md:shadow-[var(--shadow-sm)]">
      <span className="flex items-center justify-between text-[14px] text-muted-foreground">{label}<ChevronRight size={15} className="text-faint" aria-hidden /></span>
      {value === "—" ? <span className="mt-2 text-[16px] font-medium text-faint">Nothing yet</span> : <b className="mt-1.5 text-[27px] leading-none tracking-[-0.03em]" data-nums="">{value}</b>}
      <span className="mt-1.5 min-h-5">{children}</span>
    </SoftLink>
  );
}

/** The first screen: four numbers, what stands out in sentences, and the children to
 *  start with. Each one opens the place it was worked out. */
export function Summary({ v, has, all }: { v: View; has: { fees: boolean; attendance: boolean; assessment: boolean }; all: boolean }) {
  const { f, prev } = v, found = findings(f, prev, v.subjectName, has);
  const old = new Map(prev?.kids.map((k) => [k.id, k]) ?? []);
  const kids = lookFirst(f.kids, (k) => reasons(k, old.get(k.id)));
  const rate = inSchool(f.kids), avg = schoolAvg(f.kids), got = collected(f.kids), roll = f.kids.filter((k) => !f.live || k.status === "active").length;
  const cls = new Map(f.classes.map((c) => [c.id, c.name]));
  if (all) return (
    <>
      <SoftLink scroll href={v.go({ l: null })} className="mb-3 inline-flex min-h-10 items-center text-[14.5px] font-medium text-primary">← Summary</SoftLink>
      <h2 className="mb-1 text-[17px] font-semibold">Children to look at first</h2>
      <p className="mb-3 text-[14.5px] text-muted-foreground">{kids.length} with two or more things going wrong together.</p>
      <RowList>{kids.slice(0, v.page * 30).map(({ k, why }) => <Row key={k.id} href={`/students/${k.id}`} title={k.name} sub={<span className="whitespace-normal">{v.one ? "" : `${cls.get(k.classId)} · `}{why.join(", ")}</span>} />)}</RowList>
      {kids.length > v.page * 30 && <SoftLink href={v.go({ p: String(v.page + 1) })} className="mt-3 flex min-h-11 items-center justify-center rounded-lg border border-border bg-card text-[14.5px] font-medium hover:bg-muted">Show more ({kids.length - v.page * 30} left)</SoftLink>}
    </>
  );
  return (
    <>
      <div className="mb-6 grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-border shadow-[var(--shadow-sm)] md:grid-cols-4 md:gap-3 md:overflow-visible md:bg-transparent md:shadow-none">
        {has.attendance && <Num href={v.go({ s: "attendance" })} label="In school" value={pc(rate)}><Change now={rate} was={prev && inSchool(prev.kids)} unit="%" /></Num>}
        {has.assessment && <Num href={v.go({ s: "scores" })} label="Average score" value={pc(avg)}><Change now={avg} was={prev && schoolAvg(prev.kids)} unit="%" /></Num>}
        {has.fees && <Num href={v.go({ s: "money" })} label="Fees collected" value={pc(got)}><span className="text-[13.5px] text-muted-foreground" data-nums="">{got === null ? "No bills yet" : `${cedis(sum(f.kids, owes))} owed`}</span></Num>}
        <Num href={v.go({ s: "children" })} label="Children" value={String(roll)}><span className="text-[13.5px] text-muted-foreground">{f.classes.length} class{f.classes.length === 1 ? "" : "es"}</span></Num>
      </div>

      <SectionHead title="What stands out" className="mt-0" />
      {found.length ? (
        <ul className="mb-6 divide-y divide-border overflow-hidden rounded-lg bg-card shadow-[var(--shadow-sm)]">
          {found.slice(0, 7).map((x) => (
            <li key={x.text}>
              <Link href={v.go(x.go)} className="flex min-h-16 items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50">
                <i aria-hidden className={cn("w-1 shrink-0 self-stretch rounded-full", TONE[x.tone][0])} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] text-muted-foreground">{TONE[x.tone][1]} · {x.area}</span>
                  <span className="block text-[15.5px] font-semibold leading-snug">{x.text}</span>
                  <span className="mt-0.5 block text-[14px] text-muted-foreground" data-nums="">{x.more}</span>
                </span>
                <ChevronRight size={16} className="shrink-0 text-faint" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      ) : <Card className="mb-6 text-[15px] text-muted-foreground">{rate === null && avg === null && got === null ? "Nothing to report yet. This fills up as registers, scores and payments come in." : "Nothing unusual. Every number is close to what it normally is."}</Card>}

      {kids.length > 0 && (
        <>
          <SectionHead title="Children to look at first" sub={`${kids.length} with two or more problems`} className="mt-0" />
          <RowList>
            {kids.slice(0, 6).map(({ k, why }) => <Row key={k.id} href={`/students/${k.id}`} title={k.name}
              sub={<span className="whitespace-normal">{v.one ? "" : `${cls.get(k.classId)} · `}{why.join(", ")}</span>}
              trailing={<ChevronRight size={16} className="text-faint" aria-hidden />} />)}
          </RowList>
          {kids.length > 6 && <SoftLink scroll href={v.go({ l: "first" })} className="mt-3 flex min-h-11 items-center justify-center rounded-lg border border-border bg-card text-[14.5px] font-medium hover:bg-muted">See all {kids.length}</SoftLink>}
        </>
      )}
      {avg !== null && <p className="mt-5 text-[13.5px] text-muted-foreground">Averages count only the tests and exams already marked ({f.kids.filter((k) => avgOf(k) !== null).length} children so far).</p>}
    </>
  );
}
