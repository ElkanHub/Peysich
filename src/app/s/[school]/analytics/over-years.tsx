import Link from "next/link";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { attendanceRecords, enrollments, feeInvoiceLines, feeInvoices, reportCards } from "@/db/schema";
import { listTerms } from "@/core/terms";
import { Card, Empty } from "@/ui/kit";
import { rateTone } from "@/ui/marks";

const ghs = (p: number) => `GHS ${Math.round(p / 100).toLocaleString("en-GB")}`;

/** The school from one year to the next, a row a term. Closed terms are read
 *  from what was written down when they closed; only the running one is added
 *  up. What was charged leaves out debts brought forward, so no cedi counts in
 *  two terms. */
export async function OverYears({ schoolId }: { schoolId: string }) {
  const terms = (await listTerms(schoolId)).filter((t) => t.state !== "upcoming");
  const live = terms.filter((t) => t.state !== "closed" || !t.closeSummary).map((t) => t.id);
  const [roll, money, brought, avg, att] = await Promise.all([
    db.select({ y: enrollments.yearId, n: sql<number>`count(*)` }).from(enrollments).where(eq(enrollments.schoolId, schoolId)).groupBy(enrollments.yearId),
    db.select({ t: feeInvoices.termId, total: sql<number>`sum(${feeInvoices.totalPesewas})`, paid: sql<number>`sum(${feeInvoices.paidPesewas})` }).from(feeInvoices).where(eq(feeInvoices.schoolId, schoolId)).groupBy(feeInvoices.termId),
    db.select({ t: feeInvoices.termId, p: sql<number>`sum(${feeInvoiceLines.amountPesewas})` }).from(feeInvoiceLines).innerJoin(feeInvoices, eq(feeInvoices.id, feeInvoiceLines.invoiceId))
      .where(and(eq(feeInvoices.schoolId, schoolId), eq(feeInvoiceLines.source, "carry_forward"))).groupBy(feeInvoices.termId),
    // the average on the cards that went home: they never change, whatever the grading does later
    db.select({ t: reportCards.termId, v: sql<number>`avg((s->>'total')::numeric)` }).from(reportCards)
      .innerJoin(sql`lateral jsonb_array_elements(${reportCards.data}->'subjects') s`, sql`coalesce((s->>'empty')::boolean, false) = false`)
      .where(and(eq(reportCards.schoolId, schoolId), eq(reportCards.published, true))).groupBy(reportCards.termId),
    live.length ? db.select({ t: attendanceRecords.termId, n: sql<number>`count(*)`, a: sql<number>`count(*) filter (where ${attendanceRecords.status} <> 'absent')` })
      .from(attendanceRecords).where(and(eq(attendanceRecords.schoolId, schoolId), sql`${attendanceRecords.termId} in ${live}`)).groupBy(attendanceRecords.termId) : [],
  ]);
  if (terms.length < 2) return <Empty title="One term is not a story yet" hint="From the second term, each one is set beside the last here." />;
  const R = new Map(roll.map((r) => [r.y, Number(r.n)])), M = new Map(money.map((m) => [m.t, m])), B = new Map(brought.map((b) => [b.t, Number(b.p)]));
  const V = new Map(avg.map((a) => [a.t, Math.round(Number(a.v))])), A = new Map(att.map((a) => [a.t, Math.round((Number(a.a) / Number(a.n)) * 100)]));
  const years = [...new Map(terms.map((t) => [t.yearId, t.year.name])).entries()];
  const most = Math.max(1, ...terms.map((t) => Number(M.get(t.id)?.total ?? 0) - (B.get(t.id) ?? 0)));
  return (
    <div className="max-w-3xl space-y-5">
      {years.map(([id, name], i) => {
        const n = R.get(id) ?? 0, before = R.get(years[i + 1]?.[0] ?? "") ?? 0;
        return (
          <section key={id}>
            <h2 className="mb-2 text-[17px] font-semibold" data-nums="">{name}
              <span className="ml-2.5 text-[14px] font-normal text-muted-foreground">{n} children{before ? `, ${n === before ? "the same as" : `${Math.abs(n - before)} ${n > before ? "more" : "fewer"} than`} the year before` : ""}</span></h2>
            <Card className="divide-y divide-border p-0">
              {terms.filter((t) => t.yearId === id).map((t) => {
                const m = M.get(t.id), own = Number(m?.total ?? 0) - (B.get(t.id) ?? 0), paid = Number(m?.paid ?? 0);
                const rate = t.state === "closed" && t.closeSummary ? t.closeSummary.attendanceRate : A.get(t.id) ?? null;
                return (
                  <Link key={t.id} href={t.state === "closed" ? `/archives/${t.id}` : "/"} className="grid grid-cols-[4.5rem_1fr_1fr] items-center gap-x-4 gap-y-2 px-4 py-3 transition-colors first:rounded-t-lg last:rounded-b-lg hover:bg-muted/50 sm:grid-cols-[5rem_6rem_6rem_1fr]">
                    <span className="text-[15px] font-semibold">{t.name}{t.state !== "closed" && <span className="block text-[12.5px] font-normal text-success">so far</span>}</span>
                    <span><b className={`block text-[16px] leading-tight ${rateTone(rate)}`} data-nums="">{rate === null ? "—" : `${rate}%`}</b><span className="text-[12.5px] text-muted-foreground">in school</span></span>
                    <span><b className="block text-[16px] leading-tight" data-nums="">{V.has(t.id) ? `${V.get(t.id)}%` : "—"}</b><span className="text-[12.5px] text-muted-foreground">average</span></span>
                    <span className="max-sm:col-span-3">
                      <span className="flex justify-between text-[13px]" data-nums=""><span>{ghs(paid)} collected</span><span className="text-muted-foreground">{ghs(own)} charged</span></span>
                      <span className="mt-1 block h-2 rounded-full bg-muted" style={{ width: `${Math.max(8, (own / most) * 100)}%` }}><span className="block h-full rounded-full bg-success" style={{ width: `${own ? Math.min(100, (paid / own) * 100) : 0}%` }} /></span>
                    </span>
                  </Link>
                );
              })}
            </Card>
          </section>
        );
      })}
    </div>
  );
}
