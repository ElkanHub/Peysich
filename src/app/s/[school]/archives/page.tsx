import Link from "next/link";
import { ChevronDown, Search } from "lucide-react";
import { requireSchool } from "@/core/school-context";
import { listTerms } from "@/core/terms";
import { Card, Empty, PageHeader, Row, btnCls, inputCls } from "@/ui/kit";

const ghs = (p: number) => `GHS ${Math.round(p / 100).toLocaleString("en-GB")}`;

const short = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** Archives (docs/11 §2.6): every closed term under its year, newest first.
 *  The latest year is open; older ones are one line until they are wanted. */
export default async function Archives({ params }: { params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const { school, user } = await requireSchool(slug, ["admin", "teacher"]);
  const all = await listTerms(school.id);
  const years = [...new Map(all.map((t) => [t.yearId, t.year])).values()].sort((a, b) => b.startsAt.localeCompare(a.startsAt))
    .map((y) => ({ ...y, of: all.filter((t) => t.yearId === y.id).length,
      terms: all.filter((t) => t.yearId === y.id && t.state === "closed" && t.openedAt).sort((a, b) => a.startsAt.localeCompare(b.startsAt)) }))
    .filter((y) => y.terms.length);

  return (
    <div className="max-w-3xl">
      <PageHeader title="Archives" sub="Closed terms, kept as they were. Nothing here can change." />
      {!years.length && <Empty state="archived" title="Nothing archived yet" hint="A term appears here the day it is closed from Home." />}

      {years.length > 0 && (
        <form action="/students" className="mb-5 flex gap-2">
          <input type="hidden" name="status" value="all" />
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Find a child, past or present</span>
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input name="search" required placeholder="Find a child, past or present" className={inputCls + " h-11 pl-9 text-[15px]"} />
          </label>
          <button className={btnCls + " h-11"}>Find</button>
        </form>
      )}

      {years.map((y, i) => {
        const last = y.terms.at(-1)!.closeSummary;
        const collected = y.terms.reduce((a, t) => a + (t.closeSummary?.collectedPesewas ?? 0), 0);
        const rates = y.terms.map((t) => t.closeSummary?.attendanceRate).filter((r): r is number => r != null);
        return (
          <details key={y.id} open={i === 0} className="group mb-3">
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-1 [&::-webkit-details-marker]:hidden">
              <span>
                <span className="text-[18px] font-semibold" data-nums="">{y.name}</span>
                <span className="block text-[13.5px] text-muted-foreground" data-nums="">
                  {[y.terms.length < y.of ? `${y.terms.length} of ${y.of} terms closed` : null,
                    last ? `${last.students} children` : null,
                    rates.length ? `${Math.round(rates.reduce((a, b) => a + b, 0) / rates.length)}% attendance` : null,
                    user.role === "admin" ? `${ghs(collected)} collected` : null].filter(Boolean).join(" · ")}
                </span>
              </span>
              <ChevronDown size={18} className="shrink-0 text-faint transition-transform group-open:rotate-180" />
            </summary>
            <Card className="mt-1 divide-y divide-border p-0">
              {y.terms.map((t) => {
                const s = t.closeSummary;
                return (
                  <Row key={t.id} href={`/archives/${t.id}`} className="first:rounded-t-lg last:rounded-b-lg"
                    title={t.name}
                    sub={<span data-nums="">{short(t.startsAt)} to {short(t.endsAt)}{s?.attendanceRate != null ? ` · ${s.attendanceRate}% attendance` : ""}</span>}
                    trailing={<span className="text-[14px] font-medium text-primary">Open</span>} />
                );
              })}
            </Card>
            {/* what a year ended owing is its last term's figure: each term's debt is carried into the next */}
            {user.role === "admin" && last && last.outstandingPesewas > 0 && (
              <p className="mt-2 px-1 text-[13.5px] text-muted-foreground" data-nums="">{ghs(last.outstandingPesewas)} was still owed when {y.terms.at(-1)!.name} closed. It moved onto the next bills. <Link href="/fees" className="font-medium text-primary">Fees today</Link></p>
            )}
          </details>
        );
      })}
    </div>
  );
}
