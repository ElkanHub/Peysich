import { fmtDate } from "@/lib/day";
import { classesDuring } from "@/core/placement";
import { Filters, Pagination } from "@/ui/list-controls";
import { TermPicker } from "@/ui/term-picker";
import { schoolToday } from "@/core/clock";
import Link from "next/link";
import { and, eq, sql, inArray, gte, isNotNull, or } from "drizzle-orm";
import { db } from "@/db";
import {
  feeInvoices, feeInvoiceLines, feePayments, ledgerEntries, students, classes,
  levels, guardians, studentGuardians, user as userTable,
} from "@/db/schema";
import { requireModule } from "@/core/school-context";
import { getViewingTerm, pickerTerms } from "@/core/terms";
import { TermBanner } from "@/ui/term-banner";
import { getParentChildren } from "@/core/portal";
import { canFeeAction } from "@/core/access";
import { getFeesConfig, getRemindersSent, reminderBody, confirmTail, ghs } from "@/modules/fees/config";
import { render } from "@/messaging/render";
import { smsParts } from "@/messaging/sms-parts";
import { costSentence, quoteSms } from "@/messaging/wallet";
import { billsOf, generateInvoicesForTerm, leaversOwing } from "@/modules/fees/engine";
import { HowToPay } from "@/modules/fees/how-to-pay";
import { generateInvoices, sendFeeReminders } from "./actions";
import { Card, PageHeader, Stat, StatStrip, Spot, Empty, Badge, Row, RowList, SectionHead, Tabs, btnCls, btnGhostCls, inputCls } from "@/ui/kit";
import { ConfirmButton } from "@/ui/confirm";
import { ChildAvatar } from "@/ui/child-avatar";

/** No decimals: for a tile or a short line, where the exact figure is a tap away. */
const cedis = (p: number) => `GHS ${Math.round(p / 100).toLocaleString("en-GB")}`;
const big = btnCls + " h-11 text-[14.5px]";
const bigGhost = btnGhostCls + " h-11 text-[14.5px] text-foreground";
const bigBtn = btnCls + " h-11 text-[14.5px]";

export default async function Fees({ params, searchParams }: {
  params: Promise<{ school: string }>;
  searchParams: Promise<{ q?: string; c?: string; f?: string; child?: string; tab?: string; t?: string; page?: string }>;
}) {
  const { school: slug } = await params;
  const sp = await searchParams;
  const { school, user } = await requireModule(slug, "fees");
  const term = await getViewingTerm(school.id, sp.t);
  const cfg = getFeesConfig(school.settings);
  if (!term) return <Empty state="welcome" title="No academic year yet" hint="Set up your year and terms in Settings first." />;
  const today = schoolToday(school);

  // ═══ parent: the fee stub — everything about their children's money ═══
  if (user.role === "parent") {
    const kids = (await getParentChildren(school.id, user.id, term.id)).filter((k) => k.classId || k.owingPesewas > 0);
    if (!kids.length) return <Empty title="No children linked" hint="Please contact the school office." />;
    const active = kids.find((k) => k.id === sp.child) ?? kids[0];
    const [[inv], ledger] = await Promise.all([
      db.select().from(feeInvoices).where(and(
        eq(feeInvoices.studentId, active.id), eq(feeInvoices.termId, term.id))),
      db.select().from(ledgerEntries).where(and(
        eq(ledgerEntries.schoolId, school.id), eq(ledgerEntries.studentId, active.id)))
        .orderBy(ledgerEntries.at),
    ]);
    const [lines, pays] = await Promise.all([
      inv ? db.select().from(feeInvoiceLines).where(eq(feeInvoiceLines.invoiceId, inv.id))
        .orderBy(feeInvoiceLines.sortOrder) : Promise.resolve([]),
      db.select({
        id: feePayments.id, amountPesewas: feePayments.amountPesewas, method: feePayments.method,
        receiptNo: feePayments.receiptNo, createdAt: feePayments.createdAt, voidedAt: feePayments.voidedAt,
        invoiceId: feePayments.invoiceId, studentId: feeInvoices.studentId,
      }).from(feePayments)
        .innerJoin(feeInvoices, eq(feePayments.invoiceId, feeInvoices.id))
        .where(and(eq(feePayments.schoolId, school.id), eq(feeInvoices.studentId, active.id)))
        .orderBy(sql`${feePayments.createdAt} desc`),
    ]);
    const billed = inv ? (await billsOf(school.id, active.id)).find((b) => b.id === inv.id) : undefined;
    const owing = billed?.owesPesewas ?? 0;
    const paidShare = inv && inv.totalPesewas > 0 ? Math.min(100, Math.round((inv.paidPesewas / inv.totalPesewas) * 100)) : 0;
    const daysLeft = inv?.dueDate ? Math.ceil((Date.parse(inv.dueDate) - Date.parse(today)) / 86400000) : null;
    const statement: (typeof ledger[number] & { balance: number })[] = [];
    for (const e of ledger) {
      const prev = statement.at(-1)?.balance ?? 0;
      statement.push({ ...e, balance: prev + e.debitPesewas - e.creditPesewas });
    }

    return (
      <div className="max-w-3xl">
      <PageHeader title="Fees" sub="Bills, receipts and the whole account, for each child" />
        <TermPicker className="mb-4" terms={await pickerTerms(school.id, term.id)} active={term.id} />
        <div className="chip-row mb-4 flex flex-wrap gap-2">
          {kids.map((k) => {
            const isActive = k.id === active.id;
            return (
              <Link key={k.id} href={`/fees?child=${k.id}${sp.t ? `&t=${sp.t}` : ""}`} aria-current={isActive ? "true" : undefined}
                className={`flex min-h-11 items-center gap-2 rounded-full py-1 pl-1 pr-3.5 text-[14px] font-medium transition-colors ${isActive
                  ? "bg-brand-container text-on-brand-container shadow-[var(--shadow-sm)] ring-2 ring-primary/35 ring-offset-2 ring-offset-background"
                  : "border border-border hover:bg-muted"}`}>
                <ChildAvatar photoUrl={k.photoUrl} initials={`${k.firstName[0]}${k.lastName[0]}`}
                  owing={k.owingPesewas > 0} className="h-8 w-8 text-[11px]" />
                <span className="min-w-0">
                  {k.firstName}
                  <span className={isActive ? "ml-1 opacity-80" : "ml-1 text-muted-foreground"}>· {k.className}</span>
                  {isActive && <span className="ml-1.5 text-[10.5px] font-bold uppercase tracking-wider opacity-90">open</span>}
                </span>
              </Link>
            );
          })}
        </div>

        {/* the balance card: ink, the amount once, the two actions — the one bank-app moment */}
        <Card className="relative mb-4 overflow-hidden bg-ink text-ink-text-strong md:max-w-[520px]">
          <Spot name="spot-momo-phone" size={120} className="absolute -right-6 -top-4 h-[110px] w-[126px] opacity-90" />
          <p className="relative text-[11px] font-semibold uppercase tracking-wider text-[#e9a9c9]">
            {term.year?.name} · {term.name} — {active.firstName} {active.lastName}
          </p>
          {inv ? (
            <>
              <p className={`relative text-[30px] font-bold tracking-tight ${owing ? "text-white" : "text-[#3fbd8a]"}`} data-nums="">
                {owing ? ghs(owing) : billed?.movedTo ? `Moved to ${billed.movedTo}` : "Cleared ✓"}
                {owing > 0 && <span className="ml-2 text-[14px] font-medium text-ink-text">to pay</span>}
              </p>
              {inv.dueDate && owing > 0 && (
                <Badge tone={daysLeft !== null && daysLeft < 0 ? "danger" : "warning"}>
                  {daysLeft !== null && daysLeft < 0 ? `was due ${inv.dueDate}` : `due ${inv.dueDate}${daysLeft !== null ? ` · ${daysLeft} days left` : ""}`}
                </Badge>
              )}
            </>
          ) : (
            <p className="relative mt-1 text-sm text-ink-text">No bill for this term yet.</p>
          )}
          {inv && inv.totalPesewas > 0 && (
            <>
              <div className="relative mt-3 h-2 overflow-hidden rounded-full bg-white/20">
                <div className="h-full rounded-full bg-[#3fbd8a]" style={{ width: `${paidShare}%` }} />
              </div>
              <p className="relative mt-1 text-[12.5px] text-ink-text" data-nums="">
                Paid {ghs(inv.paidPesewas)} of {ghs(inv.totalPesewas)}
              </p>
            </>
          )}
          {inv && (
            <div className="relative mt-4 flex flex-wrap gap-2">
              {owing > 0 && <a href="#howtopay" className={bigBtn}>How to pay</a>}
              <a href={`/api/fees/pdf/invoice/${inv.id}`} target="_blank" className={bigGhost}>Download bill (PDF)</a>
              <Link href={`/fees/invoice/${inv.id}`} className={bigGhost}>View or print bill</Link>
            </div>
          )}
        </Card>

        <div className="grid items-start gap-4 md:grid-cols-2">
          <Card>
            <h2 className="font-semibold">This term&apos;s bill</h2>
            {lines.length ? (
              <table className="mt-2 w-full text-sm" data-nums="">
                <tbody>
                  {lines.map((l) => (
                    <tr key={l.id} className="border-b border-border last:border-0">
                      <td className={`py-1.5 ${l.amountPesewas < 0 ? "text-success" : ""}`}>
                        {l.label}
                        {l.source === "carry_forward" && <span className="ml-1.5 rounded-full bg-brand-soft px-1.5 py-0.5 text-[10.5px] font-medium text-primary">brought forward from last term</span>}
                      </td>
                      <td className={`py-1.5 text-right ${l.amountPesewas < 0 ? "text-success" : ""}`}>
                        {(l.amountPesewas / 100).toFixed(2)}
                      </td>
                    </tr>
                  ))}
                  <tr className="font-semibold"><td className="py-1.5">Total</td>
                    <td className="py-1.5 text-right">{inv ? (inv.totalPesewas / 100).toFixed(2) : ""}</td></tr>
                  <tr className="text-success"><td className="py-1.5">Paid so far</td>
                    <td className="py-1.5 text-right">{inv ? (inv.paidPesewas / 100).toFixed(2) : ""}</td></tr>
                  <tr className={`font-semibold ${owing ? "text-danger" : "text-success"}`}>
                    <td className="py-1.5">Left to pay</td>
                    <td className="py-1.5 text-right">{(owing / 100).toFixed(2)}</td></tr>
                </tbody>
              </table>
            ) : <p className="mt-2 text-sm text-muted-foreground">The bill appears here once the school issues it.</p>}
          </Card>
          <div id="howtopay"><HowToPay cfg={cfg} schoolName={school.name} /></div>
        </div>

        <Card className="mt-4">
          <h2 className="font-semibold">Receipts</h2>
          <ul className="mt-2 divide-y divide-border text-sm" data-nums="">
            {pays.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-1">
                <span className={p.voidedAt ? "line-through opacity-60" : ""}>
                  <b>{p.receiptNo ?? "—"}</b>
                  <span className="ml-2 text-muted-foreground">{fmtDate(p.createdAt)} · {ghs(p.amountPesewas)} · {p.method}</span>
                  {p.voidedAt && <Badge tone="danger">void</Badge>}
                </span>
                <span className="flex gap-1 text-[14px] font-medium">
                  <Link href={`/fees/receipt/${p.id}`} className="inline-flex h-11 items-center px-2 text-primary">View or print</Link>
                  <a href={`/api/fees/pdf/receipt/${p.id}`} target="_blank" className="inline-flex h-11 items-center px-2 text-primary">Download PDF</a>
                </span>
              </li>
            ))}
            {!pays.length && <li className="py-1.5 text-muted-foreground">Payments the office records show here instantly.</li>}
          </ul>
          <details className="mt-3">
            <summary className="inline-flex min-h-11 cursor-pointer items-center text-[14px] font-medium text-primary">Full statement</summary>
            <div className="overflow-x-auto"><table className="min-w-[520px] mt-2 w-full text-[13px]" data-nums="">
              <thead><tr className="text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                <th className="py-1">Date</th><th>Item</th><th className="text-right">Debit</th><th className="text-right">Credit</th><th className="text-right">Balance</th></tr></thead>
              <tbody>
                {statement.map((e) => (
                  <tr key={e.id} className="border-b border-border last:border-0">
                    <td className="py-1">{fmtDate(e.at)}</td>
                    <td className="max-w-44 truncate pr-2">{e.memo}</td>
                    <td className="text-right">{e.debitPesewas ? (e.debitPesewas / 100).toFixed(2) : ""}</td>
                    <td className="text-right text-success">{e.creditPesewas ? (e.creditPesewas / 100).toFixed(2) : ""}</td>
                    <td className="text-right font-medium">{(e.balance / 100).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </details>
        </Card>
      </div>
    );
  }

  // ═══ admin: the fees desk — "Who is paying?" first, the books below ═══
  const canGenerate = await canFeeAction(school.id, user.id, user.role, "generate");
  const canCatalog = await canFeeAction(school.id, user.id, user.role, "catalog");
  const [totals, invRows, roster0, cls, todayPays, preview, leavers] = await Promise.all([
    db.select({
      billed: sql<number>`coalesce(sum(total_pesewas),0)`,
      paid: sql<number>`coalesce(sum(paid_pesewas),0)`,
      n: sql<number>`count(*)`,
    }).from(feeInvoices)
      .where(and(eq(feeInvoices.schoolId, school.id), eq(feeInvoices.termId, term.id))),
    db.select({
      id: feeInvoices.id, total: feeInvoices.totalPesewas, paid: feeInvoices.paidPesewas,
      status: feeInvoices.status, dueDate: feeInvoices.dueDate, studentId: feeInvoices.studentId,
    }).from(feeInvoices)
      .where(and(eq(feeInvoices.schoolId, school.id), eq(feeInvoices.termId, term.id))),
    // everyone at the school, and whoever was billed that term and has since left
    db.select({ id: students.id, firstName: students.firstName, lastName: students.lastName, classId: students.classId, status: students.status })
      .from(students).leftJoin(feeInvoices, and(eq(feeInvoices.studentId, students.id), eq(feeInvoices.termId, term.id)))
      .where(and(eq(students.schoolId, school.id), or(eq(students.status, "active"), isNotNull(feeInvoices.id)))),
    db.select({ id: classes.id, name: classes.name, sortOrder: levels.sortOrder })
      .from(classes).innerJoin(levels, eq(classes.levelId, levels.id))
      .where(eq(classes.schoolId, school.id)),
    db.select({
      amountPesewas: feePayments.amountPesewas, method: feePayments.method,
      recordedBy: feePayments.recordedBy, voidedAt: feePayments.voidedAt,
    }).from(feePayments).where(and(
      eq(feePayments.schoolId, school.id),
      gte(feePayments.createdAt, new Date(today + "T00:00:00")))),
    // what "Create bills" would do — the confirm box shows these numbers
    canGenerate && !term.viewingPast ? generateInvoicesForTerm(school, term.id, user.id, { dryRun: true }) : null,
    leaversOwing(school.id),
  ]);
  // the class each child sat in that term, not the one they have moved to since
  const at = term.viewingPast ? await classesDuring(school.id, roster0.map((r) => r.id), term) : null;
  const roster = at ? roster0.filter((r) => at.has(r.id)).map((r) => ({ ...r, classId: at.get(r.id)! })) : roster0;
  const t = totals[0];
  const nBills = Number(t.n);
  const invByStudent = new Map(invRows.map((i) => [i.studentId, i]));
  const classNameById = new Map(cls.map((c) => [c.id, c.name]));
  const overdue = invRows.filter((i) => i.status !== "paid" && i.dueDate && i.dueDate < today);
  const clsOrdered = [...cls].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
    .filter((c) => roster.some((r) => r.classId === c.id));
  const PER = 40, page = Math.max(1, Number(sp.page) || 1);
  const book = roster.filter((r) => !sp.c || r.classId === sp.c).map((r) => { const i = invByStudent.get(r.id); return { r, i, owes: i ? Math.max(0, i.total - i.paid) : 0 }; })
    .filter((x) => sp.f === "all" || x.owes > 0)
    .sort((a, b) => b.owes - a.owes || a.r.lastName.localeCompare(b.r.lastName));
  const live = todayPays.filter((p) => !p.voidedAt);
  const todayTotal = live.reduce((a, p) => a + p.amountPesewas, 0);
  // today's money: per cashier per method
  const cashierIds = [...new Set(live.map((p) => p.recordedBy).filter(Boolean))] as string[];
  const cashierNames = cashierIds.length
    ? new Map((await db.select({ id: userTable.id, name: userTable.name }).from(userTable)
        .where(inArray(userTable.id, cashierIds))).map((u) => [u.id, u.name]))
    : new Map<string, string>();
  const byCashier = new Map<string, { cash: number; other: number; n: number }>();
  for (const p of live) {
    const k = p.recordedBy ?? "—";
    const row = byCashier.get(k) ?? { cash: 0, other: 0, n: 0 };
    if (p.method === "cash") row.cash += p.amountPesewas; else row.other += p.amountPesewas;
    row.n++; byCashier.set(k, row);
  }

  // "Who is paying?" — a name search over active students (server side, in memory:
  // the roster is already here for the books below)
  const q = (sp.q ?? "").trim().toLowerCase();
  const hits = q
    ? roster.filter((r) => `${r.firstName} ${r.lastName} ${r.lastName} ${r.firstName}`.toLowerCase().includes(q))
        .sort((a, b) => a.lastName.localeCompare(b.lastName)).slice(0, 25)
    : [];

  const goneHits = q ? leavers.filter((l) => `${l.firstName} ${l.lastName} ${l.lastName} ${l.firstName}`.toLowerCase().includes(q)).slice(0, 10) : [];
  const keep = term.viewingPast ? `&t=${term.id}` : "";
  const tab = ["today", "ledger", "reminders", "left"].includes(sp.tab ?? "") ? sp.tab! : "today";
  const studentById = new Map(roster.map((r) => [r.id, r]));
  const overdueRows = overdue
    .map((i) => ({ i, s: studentById.get(i.studentId) }))
    .filter((x) => x.s)
    .sort((a, b) => (a.i.dueDate! < b.i.dueDate! ? -1 : 1));
  const daysLate = (due: string) => Math.max(1, Math.floor((Date.parse(today) - Date.parse(due)) / 86400000));
  // reminders: who gets texted, what it says, what it costs — before the tap
  const sentToday = (() => { const s = getRemindersSent(school.settings); return s && s.at.toDateString() === new Date().toDateString() ? s : null; })();
  const reminderPhones = tab === "reminders" && overdueRows.length
    ? await db.select({ phone: guardians.phone }).from(studentGuardians)
        .innerJoin(guardians, eq(studentGuardians.guardianId, guardians.id))
        .where(inArray(studentGuardians.studentId, overdueRows.map((x) => x.i.studentId)))
    : [];
  const nParents = reminderPhones.length;
  const sampleOwing = overdueRows[0] ? overdueRows[0].i.total - overdueRows[0].i.paid : 0;
  const reminderText = reminderBody(school.name, cfg, sampleOwing);
  // what the SMS will take from the messaging balance — in the confirm, before the tap
  const reminderQuote = nParents ? await quoteSms(school.id, nParents, smsParts(reminderText)) : null;
  // waiting only while the balance is still short: a top-up lets them go
  const waiting = sentToday && reminderQuote && !reminderQuote.enough ? sentToday.waiting : 0;
  const billQuote = preview && preview.created > 0
    ? await quoteSms(school.id, preview.created, smsParts(render("bill", {
        school: school.name, term: term.name, amount: ghs(preview.totalPesewas), due: today, confirm: confirmTail(cfg) })))
    : null;
  const generateBox = preview && preview.created > 0 && (
    <form action={generateInvoices.bind(null, slug)}>
      <ConfirmButton className={big}
        title={`Create ${term.name} bills?`}
        body={`${preview.created} ${preview.created === 1 ? "child" : "children"}, totalling ${ghs(preview.totalPesewas)}. Each parent gets an SMS. ${billQuote ? costSentence(billQuote) : ""}`}
        confirmLabel="Create bills">
        Create bills{nBills > 0 ? ` for ${preview.created} new ${preview.created === 1 ? "child" : "children"}` : ""}
      </ConfirmButton>
    </form>
  );

  return (
    <div className="max-w-4xl">
      <PageHeader title="Fees"
        sub={`${nBills} bill${nBills === 1 ? "" : "s"} in ${term.name}`}
        action={canCatalog && !term.viewingPast ? { href: "/fees/setup", label: "Fee amounts" } : undefined} />
      {term.viewingPast && <TermBanner term={term} />}

      <Tabs active={tab} tabs={[
        { key: "today", label: term.viewingPast ? "The term" : "Today", href: `/fees?tab=today${keep}` },
        { key: "ledger", label: "Owing", href: `/fees?tab=ledger${keep}` },
        ...(term.viewingPast ? [] : [{ key: "reminders", label: overdue.length ? `Late · ${overdue.length}` : "Late", href: "/fees?tab=reminders" }]),
        ...(leavers.length && !term.viewingPast ? [{ key: "left", label: `Left · ${leavers.length}`, href: "/fees?tab=left" }] : []),
      ]} />
      <TermPicker className="mb-4" terms={await pickerTerms(school.id, term.id)} active={term.id} drop={["page", "c"]} />

      {tab === "today" && nBills === 0 && !term.viewingPast && (
        <Card className="mb-5">
          <h2 className="text-[17px] font-semibold">{term.name} bills are not created yet.</h2>
          <p className="mt-1 text-[14px] text-muted-foreground">
            {preview && preview.created === 0
              ? <>Set the fee amounts first{canCatalog && <> (<Link href="/fees/setup" className="font-medium text-primary">Fee amounts &amp; settings</Link>)</>}, then create the bills. Every child gets a bill with last term&apos;s balance brought forward and a due date{cfg.dueWeeks ? ` ${cfg.dueWeeks} weeks into the term` : ""}.</>
              : <>Every child gets a bill with last term&apos;s balance brought forward and a due date{cfg.dueWeeks ? ` ${cfg.dueWeeks} weeks into the term` : ""}.</>}
          </p>
          {!canGenerate && <p className="mt-2 text-[13px] text-muted-foreground">Only a full admin can create bills.</p>}
          {generateBox && <div className="mt-3">{generateBox}</div>}
        </Card>
      )}

      {/* ── who is paying? ── */}
      {tab === "today" && !term.viewingPast && <Card className="mb-5">
        <form method="get" action="/fees">
          <label htmlFor="who" className="block text-[19px] font-bold">Who is paying?</label>
          <p className="mb-2 text-[14px] text-muted-foreground">Type the child&apos;s name.</p>
          <div className="flex gap-2">
            <input id="who" name="q" defaultValue={sp.q ?? ""} autoFocus autoComplete="off"
              placeholder="e.g. Ama" className={inputCls + " h-12 text-[17px]"} />
            <button type="submit" className={big}>Search</button>
          </div>
        </form>
        {q && (
          <ul className="mt-3 divide-y divide-border">
            {hits.map((r) => {
              const i = invByStudent.get(r.id);
              const bal = i ? i.total - i.paid : 0;
              const inner = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[16px] font-semibold">{r.firstName} {r.lastName}</span>
                    <span className="text-[13px] text-muted-foreground">{classNameById.get(r.classId ?? "") ?? "No class"}</span>
                  </span>
                  <span className="text-right" data-nums="">
                    {i ? (
                      <>
                        <span className={`block text-[16px] font-bold ${bal > 0 ? "text-danger" : "text-success"}`}>{bal > 0 ? `owes ${ghs(bal)}` : "paid up"}</span>
                        <span className="text-[13px] text-primary">Record payment →</span>
                      </>
                    ) : <span className="text-[13px] text-muted-foreground">No bill this term</span>}
                  </span>
                </>
              );
              return (
                <li key={r.id}>
                  {i ? (
                    <Link href={`/fees/invoice/${i.id}${bal > 0 ? "?open=pay" : ""}`} className="flex min-h-14 items-center gap-3 py-2 hover:bg-muted/50">{inner}</Link>
                  ) : <div className="flex min-h-14 items-center gap-3 py-2">{inner}</div>}
                </li>
              );
            })}
            {goneHits.map((l) => (
              <li key={l.id}>
                <Link href={l.invoiceId ? `/fees/invoice/${l.invoiceId}?open=pay` : `/students/${l.id}?tab=fees`} className="flex min-h-14 items-center gap-3 py-2 hover:bg-muted/50">
                  <span className="min-w-0 flex-1"><span className="block text-[16px] font-semibold">{l.firstName} {l.lastName}</span><span className="text-[13px] text-muted-foreground">Left the school {l.exitDate?.slice(0, 4)}</span></span>
                  <span className="text-right" data-nums=""><span className="block text-[16px] font-bold text-danger">owes {ghs(l.owes)}</span><span className="text-[13px] text-primary">Record payment →</span></span>
                </Link>
              </li>
            ))}
            {!hits.length && !goneHits.length && <li className="py-3 text-[14px] text-muted-foreground">No child called &ldquo;{sp.q}&rdquo;. Check the spelling, or search by surname.</li>}
          </ul>
        )}
      </Card>}

      {tab === "today" && <>
      <StatStrip className="mb-5">
        <Stat label="Collected this term" value={cedis(Number(t.paid))} tone="success" />
        <Stat label="Still owed" value={cedis(Number(t.billed) - Number(t.paid))}
          tone={Number(t.billed) > Number(t.paid) ? "danger" : "success"} />
        <Stat label="Past the due date" value={String(overdue.length)}
          tone={overdue.length ? "danger" : "success"} />
        {!term.viewingPast && <Stat label="Collected today" value={cedis(todayTotal)} />}
      </StatStrip>

      {overdue.length > 0 && !term.viewingPast && (
        <Link href="/fees?tab=reminders" className="mb-5 flex min-h-12 items-center justify-between gap-3 rounded-lg bg-warning-soft px-4 py-2.5 text-[15px]">
          <span><b>{overdue.length}</b> {overdue.length === 1 ? "child is" : "children are"} past the due date.</span>
          <span className="shrink-0 font-semibold text-warning">Text parents</span>
        </Link>
      )}

      {!term.viewingPast && <Card>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">Today&apos;s money</h2>
          <span className="text-[12.5px] text-muted-foreground" data-nums="">{live.length} receipt{live.length === 1 ? "" : "s"} · {ghs(todayTotal)}</span>
        </div>
        <p className="mt-1 text-[12.5px] text-muted-foreground">
          Who collected what today, by name. Voided receipts are left out.
        </p>
        {byCashier.size ? (
          <div className="overflow-x-auto"><table className="min-w-[460px] mt-2 w-full text-sm" data-nums="">
            <thead><tr className="text-left text-[11px] uppercase tracking-wider text-muted-foreground">
              <th className="py-1">Cashier</th><th className="text-right">Cash</th>
              <th className="text-right">MoMo / bank</th><th className="text-right">Receipts</th></tr></thead>
            <tbody>
              {[...byCashier.entries()].map(([id, row]) => (
                <tr key={id} className="border-t border-border">
                  <td className="py-1.5 font-medium">{cashierNames.get(id) ?? "School office"}</td>
                  <td className="text-right">{(row.cash / 100).toFixed(2)}</td>
                  <td className="text-right">{(row.other / 100).toFixed(2)}</td>
                  <td className="text-right">{row.n}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        ) : <p className="mt-2 text-sm text-muted-foreground">No payments recorded today yet.</p>}
      </Card>}

      {nBills > 0 && generateBox && (
        <div className="mt-5">
          <p className="mb-1.5 text-[13px] text-muted-foreground">
            {preview!.created} {preview!.created === 1 ? "child admitted" : "children admitted"} since the bills were created still {preview!.created === 1 ? "has" : "have"} no bill.
          </p>
          {generateBox}
        </div>
      )}
      </>}

      {tab === "ledger" && <>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Filters current={{ c: sp.c, f: sp.f }} filters={[
            { name: "c", allLabel: "Every class", options: clsOrdered.map((c) => ({ value: c.id, label: c.name })) },
            { name: "f", allLabel: "Only who owes", options: [{ value: "all", label: "Everyone" }] },
          ]} />
          <span className="text-[14px] text-muted-foreground" data-nums="">{book.length} {book.length === 1 ? "child" : "children"}{sp.f !== "all" ? `, ${ghs(book.reduce((a, x) => a + x.owes, 0))} owed` : ""}</span>
        </div>
        {book.length ? (
          <RowList>
            {book.slice((page - 1) * PER, page * PER).map(({ r, i, owes }) => {
              const late = i && owes > 0 && i.dueDate && i.dueDate < today;
              return (
                <Row key={r.id} href={i ? `/fees/invoice/${i.id}` : undefined} title={`${r.lastName}, ${r.firstName}`}
                  sub={<span data-nums="">{classNameById.get(r.classId ?? "") ?? "No class"}{!i ? " · no bill" : i.paid === 0 ? " · nothing paid" : owes > 0 ? ` · ${cedis(i.paid)} of ${cedis(i.total)} paid` : ` · ${ghs(i.total)}`}</span>}
                  trailing={!i ? undefined : owes > 0
                    ? <span><b className="block text-[15px] text-danger" data-nums="">{ghs(owes)}</b>{late && <span className="text-[12px] text-danger">past due</span>}</span>
                    : <Badge tone="success">paid</Badge>} />
              );
            })}
          </RowList>
        ) : <Empty state="paid" title="Nobody owes anything" hint={`Every bill in ${sp.c ? classNameById.get(sp.c) : term.name} is paid.`} />}
        <Pagination page={page} count={book.length} perPage={PER} />
      </>}

      {tab === "left" && <>
        <p className="mb-3 text-[14.5px] text-muted-foreground">Children who have left the school with something still to pay. Payments are taken on their last bill.</p>
        <RowList>
          {leavers.slice((page - 1) * PER, page * PER).map((l) => (
            <Row key={l.id} href={l.invoiceId ? `/fees/invoice/${l.invoiceId}` : `/students/${l.id}?tab=fees`} title={`${l.lastName}, ${l.firstName}`}
              sub={l.exitDate ? `Left ${l.exitDate}` : "Left"} trailing={<b className="text-[15px] text-danger" data-nums="">{ghs(l.owes)}</b>} />
          ))}
        </RowList>
        <Pagination page={page} count={leavers.length} perPage={PER} />
      </>}

      {tab === "reminders" && (overdueRows.length ? <>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/60 bg-warning-soft px-4 py-3 text-[14px]">
          <span><b>{overdueRows.length}</b> {overdueRows.length === 1 ? "child is" : "children are"} past the due date.</span>
          <form action={sendFeeReminders.bind(null, slug)}>
            <ConfirmButton className={big + " bg-warning"} disabled={!!sentToday || nParents === 0}
              title={`Text ${nParents} parent${nParents === 1 ? "" : "s"}?`}
              body={<>
                <p>{reminderQuote ? costSentence(reminderQuote) : ""} Each parent gets their own child&apos;s amount.</p>
                {reminderQuote && !reminderQuote.enough && <p className="mt-1.5"><Link href="/billing?open=topup" className="font-semibold text-primary">Top up SMS first</Link></p>}
                <p className="mt-2 rounded-md bg-muted px-3 py-2 text-[14px] text-foreground">{reminderText}</p>
              </>}
              confirmLabel="Send">
              {sentToday
                ? waiting ? `${waiting} SMS waiting for balance` : `Sent at ${sentToday.at.toTimeString().slice(0, 5)} to ${sentToday.n} parent${sentToday.n === 1 ? "" : "s"}`
                : nParents === 0 ? "No parent phone numbers on file" : `Text all ${nParents} parent${nParents === 1 ? "" : "s"}`}
            </ConfirmButton>
          </form>
        </div>
        {sentToday && <p className="mb-4 text-[13px] text-muted-foreground">One reminder a day. You can send again tomorrow.{waiting ? <> The waiting ones go as soon as you <Link href="/billing?open=topup" className="font-medium text-primary">top up SMS</Link>.</> : null}</p>}
        <SectionHead title="Past due, oldest first" sub="tap to record a payment" className="mt-0" />
        <RowList>
          {overdueRows.slice((page - 1) * PER, page * PER).map(({ i, s }) => (
            <Row key={i.id} href={`/fees/invoice/${i.id}?open=pay`} title={`${s!.lastName}, ${s!.firstName}`}
              sub={`${classNameById.get(s!.classId ?? "") ?? "No class"}, ${daysLate(i.dueDate!)} day${daysLate(i.dueDate!) === 1 ? "" : "s"} late`}
              trailing={<b className="text-[15px] text-danger" data-nums="">{ghs(i.total - i.paid)}</b>} />
          ))}
        </RowList>
        <Pagination page={page} count={overdueRows.length} perPage={PER} />
      </> : (
        <Empty state="paid" title="Nobody is past the due date"
          hint="When a bill passes its due date the child appears here, ready to text the parent." />
      ))}
    </div>
  );
}
