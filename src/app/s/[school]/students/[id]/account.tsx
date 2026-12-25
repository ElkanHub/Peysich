import Link from "next/link";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { ledgerEntries } from "@/db/schema";
import { billsOf, type ChildBill } from "@/modules/fees/engine";
import { Badge, Card, Empty } from "@/ui/kit";

const ghs = (p: number) => `GHS ${(Math.abs(p) / 100).toLocaleString("en-GB", { minimumFractionDigits: 2 })}`;
const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** One child's money across every year: what they owe now, the bill of each
 *  term, and the account line by line under its year. The balance is the
 *  ledger's; a debt carried to a later bill is shown on that bill only. */
export async function Account({ schoolId, studentId }: { schoolId: string; studentId: string }) {
  const [bills, ledger] = await Promise.all([
    billsOf(schoolId, studentId),
    db.select().from(ledgerEntries).where(and(eq(ledgerEntries.schoolId, schoolId), eq(ledgerEntries.studentId, studentId))).orderBy(desc(ledgerEntries.at)),
  ]);
  const balance = ledger.reduce((a, e) => a + e.debitPesewas - e.creditPesewas, 0);
  // running balance, newest first: start at today's and undo each line
  const after = [balance];
  for (const e of ledger) after.push(after[after.length - 1] - (e.debitPesewas - e.creditPesewas));
  const lines = ledger.map((e, i) => ({ ...e, after: after[i] }));
  const years = [...new Set(lines.map((l) => l.at.getUTCFullYear()))];
  const pay = bills.find((b) => b.owesPesewas > 0);
  return (
    <>
      <Card>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <p>
            <span className="block text-[14px] text-muted-foreground">{balance > 0 ? "Owes now, all terms together" : balance < 0 ? "In credit" : "Account"}</span>
            <span className={`text-[28px] font-bold leading-tight tracking-tight ${balance > 0 ? "text-danger" : "text-success"}`} data-nums="">{balance === 0 ? "Paid up" : ghs(balance)}</span>
          </p>
          {pay && <Link href={`/fees/invoice/${pay.id}?open=pay`} className="inline-flex h-11 items-center rounded-full bg-primary px-5 text-[15px] font-semibold text-primary-foreground">Record payment</Link>}
        </div>
      </Card>
      <BillList bills={bills} href={(b) => `/fees/invoice/${b.id}`} />
      {lines.length > 0 ? (
        <Card>
          <h2 className="font-semibold">Statement</h2>
          {years.map((y, i) => (
            <details key={y} open={i === 0} className="border-b border-border last:border-0">
              <summary className="flex min-h-11 cursor-pointer items-center text-[15px] font-medium" data-nums="">{y}</summary>
              <ul className="pb-2">
                {lines.filter((l) => l.at.getUTCFullYear() === y).map((l) => (
                  <li key={l.id} className="grid grid-cols-[3.6rem_1fr_auto] items-baseline gap-x-3 py-1.5 text-[14px]" data-nums="">
                    <span className="text-muted-foreground">{day(l.at)}</span>
                    <span className="min-w-0 truncate">{l.memo}</span>
                    <span className="text-right">
                      <span className={l.creditPesewas ? "text-success" : ""}>{l.creditPesewas ? `${ghs(l.creditPesewas)} paid` : ghs(l.debitPesewas)}</span>
                      <span className="block text-[12.5px] text-muted-foreground">{l.after > 0 ? `owes ${ghs(l.after)}` : l.after < 0 ? `${ghs(l.after)} credit` : "clear"}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </Card>
      ) : <Empty title="No money recorded" hint="Bills and payments appear here as they happen." />}
    </>
  );
}

/** The bills of one child, a line a term, newest first; the old ones fold. */
export function BillList({ bills, href }: { bills: ChildBill[]; href: (b: ChildBill) => string }) {
  const line = (b: ChildBill) => (
    <Link key={b.id} href={href(b)} className="flex min-h-[60px] items-center justify-between gap-3 px-4 py-2.5 transition-colors hover:bg-muted/50">
      <span className="min-w-0">
        <span className="block text-[15px] font-semibold">{b.term} <span className="font-normal text-muted-foreground" data-nums="">{b.year}</span></span>
        <span className="block text-[13px] text-muted-foreground" data-nums="">{ghs(b.ownPesewas)}{b.broughtPesewas > 0 ? ` and ${ghs(b.broughtPesewas)} from before` : ""}</span>
      </span>
      {b.movedTo ? <span className="text-right text-[13px] text-muted-foreground" data-nums="">{ghs(b.movedPesewas)} moved to<br />{b.movedTo}</span>
        : b.owesPesewas > 0 ? <span className="text-right"><b className="block text-danger" data-nums="">{ghs(b.owesPesewas)}</b><span className="text-[12.5px] text-muted-foreground">to pay</span></span> : <Badge tone="success">paid</Badge>}
    </Link>
  );
  const old = bills.slice(4);
  return (
    <Card className="divide-y divide-border p-0">
      <h2 className="px-4 py-3 font-semibold">Bills by term</h2>
      {bills.slice(0, 4).map(line)}
      {old.length > 0 && (
        <details>
          <summary className="flex min-h-12 cursor-pointer items-center px-4 text-[14.5px] font-medium text-primary">{old.length} earlier bill{old.length === 1 ? "" : "s"}</summary>
          <div className="divide-y divide-border border-t border-border">{old.map(line)}</div>
        </details>
      )}
      {!bills.length && <p className="px-4 py-3 text-[14.5px] text-muted-foreground">No bill yet.</p>}
    </Card>
  );
}
