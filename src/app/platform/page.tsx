import { requireConsole } from "@/core/console";
import Link from "next/link";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { schools, plans, subscriptions, leads, students, feePayments } from "@/db/schema";
import { Card, Stat, Badge, DataTable, Tr, Td } from "@/ui/kit";
import { Stage } from "@/ui/home-stage";
import { greeting } from "@/lib/hero";
import { getSession } from "@/core/session";
import { isReal, moneyScope, notTestSchool, sinceLive } from "@/core/money-scope";
import { paystackMode } from "@/lib/paystack";

const ghs = (p: number) => `GHS ${(p / 100).toLocaleString()}`;

/** Overview: the business at a glance — money, funnel, movement. Real money
 *  only (core/money-scope.ts): no test school, nothing from before go-live. */
export default async function Overview() {
  await requireConsole("overview");
  const scope = await moneyScope();
  const [allSchools, allPlans, allSubs, newLeads, [stu], [gmv]] = await Promise.all([
    db.select().from(schools).where(eq(schools.isTest, false)).orderBy(desc(schools.createdAt)),
    db.select().from(plans),
    db.select().from(subscriptions).orderBy(desc(subscriptions.createdAt)),
    db.select().from(leads).where(eq(leads.status, "new")),
    db.select({ n: sql<number>`count(*)` }).from(students).where(and(eq(students.status, "active"), notTestSchool(students.schoolId))),
    db.select({ n: sql<number>`coalesce(sum(amount_pesewas),0)` }).from(feePayments)
      .where(and(notTestSchool(feePayments.schoolId), sinceLive(scope, feePayments.createdAt))),
  ]);
  const subs = allSubs.filter((s) => isReal(scope, s.schoolId, s.createdAt));
  const price = new Map(allPlans.map((p) => [p.key, p.pricePerTermPesewas]));
  const active = allSchools.filter((s) => s.status === "active");
  const trials = allSchools.filter((s) => s.status === "trial");
  const attention = allSchools.filter((s) => ["past_due", "suspended", "expired"].includes(s.status));
  const mrr = Math.round(active.reduce((a, s) => a + (price.get(s.planKey) ?? 0), 0) / 4); // a term is four months
  const collected = subs.reduce((a, s) => a + s.amountPesewas, 0);
  const recentSchools = allSchools.slice(0, 6);
  const tone = (st: string) =>
    st === "active" ? "success" : st === "trial" ? "brand" : "danger";

  const me = await getSession();
  return (
    <Stage role="platform" title={`${greeting()}, ${(me?.user.name ?? "there").split(" ")[0]}`}
      line="Schools, money and what needs attention today.">
      <MoneyModeBanner live={scope.liveSince} tests={scope.testIds.size} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Active schools" value={active.length} />
        <Stat label="MRR" value={ghs(mrr)} tone="success" />
        <Stat label="Trials running" value={trials.length} />
        <Stat label="New leads" value={newLeads.length} tone={newLeads.length ? "danger" : "default"} />
      </div>
      <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Students on platform" value={String(stu.n)} />
        <Stat label="Subscription collected" value={ghs(collected)} />
        <Stat label="School fees processed" value={ghs(Number(gmv.n))} />
        <Stat label="Needs attention" value={attention.length}
          tone={attention.length ? "danger" : "success"} />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Recent signups</h2>
            <Link href="/platform/schools" className="text-[14px] font-medium text-primary">All schools →</Link>
          </div>
          <div className="mt-3">
            <DataTable head={["School", "Plan", "Status", "Joined"]}>
              {recentSchools.map((s) => (
                <Tr key={s.id}>
                  <Td><Link href={`/platform/schools/${s.id}`} className="font-medium text-primary">{s.name}</Link></Td>
                  <Td className="capitalize">{s.planKey}</Td>
                  <Td><Badge tone={tone(s.status)}>{s.status.replace("_", " ")}</Badge></Td>
                  <Td className="text-muted-foreground">{s.createdAt.toISOString().slice(0, 10)}</Td>
                </Tr>
              ))}
            </DataTable>
          </div>
        </Card>
        <div className="space-y-4">
          <Card>
            <h2 className="font-semibold">Trials ending soon</h2>
            <ul className="mt-2.5 space-y-2 text-[14px]">
              {trials
                .sort((a, b) => +(a.trialEndsAt ?? 0) - +(b.trialEndsAt ?? 0))
                .slice(0, 5)
                .map((s) => {
                  const days = s.trialEndsAt
                    ? Math.max(0, Math.ceil((+s.trialEndsAt - Date.now()) / 86400000)) : null;
                  return (
                    <li key={s.id} className="flex justify-between">
                      <Link href={`/platform/schools/${s.id}`} className="font-medium hover:text-primary">{s.name}</Link>
                      <span className={days !== null && days <= 3 ? "text-danger" : "text-muted-foreground"}>
                        {days !== null ? `${days}d left` : "—"}
                      </span>
                    </li>
                  );
                })}
              {trials.length === 0 && <li className="text-muted-foreground">No trials running.</li>}
            </ul>
            <Link href="/platform/subscriptions" className="mt-3 inline-block text-[14px] font-medium text-primary">
              Manage subscriptions →
            </Link>
          </Card>
          <Card>
            <h2 className="font-semibold">Needs attention</h2>
            <ul className="mt-2.5 space-y-2 text-[14px]">
              {attention.slice(0, 5).map((s) => (
                <li key={s.id} className="flex justify-between">
                  <Link href={`/platform/schools/${s.id}`} className="font-medium hover:text-primary">{s.name}</Link>
                  <Badge tone="danger">{s.status.replace("_", " ")}</Badge>
                </li>
              ))}
              {attention.length === 0 && <li className="text-muted-foreground">All clear ✓</li>}
            </ul>
          </Card>
        </div>
      </div>
    </Stage>
  );
}

/** Says out loud which money the numbers are: test or real. */
function MoneyModeBanner({ live, tests }: { live: Date | null; tests: number }) {
  const testNote = tests ? ` ${tests} test school${tests === 1 ? " is" : "s are"} left out of every number.` : "";
  if (!live) return (
    <div className="mb-4 rounded-lg border border-warning/40 bg-warning-soft px-4 py-3 text-[14px] text-warning">
      <b>Test money.</b> Nothing has gone live yet, so these numbers include test payments
      {paystackMode === "test" ? " (Paystack is on test keys)" : ""}.{testNote}{" "}
      <Link href="/platform/settings#go-live" className="font-medium underline">Go live</Link> when real schools start paying.
    </div>
  );
  return (
    <p className="mb-4 text-[13px] text-muted-foreground">
      Real money since {live.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}.{testNote}
      {paystackMode !== "live" && <b className="text-danger"> Paystack is not on live keys.</b>}
    </p>
  );
}
