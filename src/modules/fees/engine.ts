import { and, desc, eq, inArray, sql, lt } from "drizzle-orm";
import { db } from "@/db";
import {
  students, classes, terms, feeTypes, feeItems, feeInvoices, feeInvoiceLines,
  feePayments, feeAdjustments, scholarships, studentScholarships, ledgerEntries,
  docCounters, guardians, studentGuardians, academicYears,
} from "@/db/schema";
import { uid } from "@/lib/utils";
import { getFeesConfig } from "./config";

/* The money engine. Three hard rules live here and nowhere else:
 *   1. invoice lines FREEZE at generation — catalog edits never touch them;
 *   2. every money event appends ONE ledger row — corrections offset, never edit;
 *   3. document numbers are minted atomically, year-prefixed, gap-free. */

// ── numbered documents ─────────────────────────────────────────────────
export async function nextDocNo(schoolId: string, kind: "receipt" | "invoice") {
  const year = new Date().getFullYear();
  const key = `${kind}-${year}`;
  await db.insert(docCounters).values({ schoolId, key, value: 0 }).onConflictDoNothing();
  const [row] = await db.update(docCounters)
    .set({ value: sql`${docCounters.value} + 1` })
    .where(and(eq(docCounters.schoolId, schoolId), eq(docCounters.key, key)))
    .returning({ value: docCounters.value });
  return `${year}-${String(row.value).padStart(6, "0")}`;
}

// ── balances (the ledger is the truth) ─────────────────────────────────
export async function studentBalance(schoolId: string, studentId: string) {
  const [r] = await db.select({
    bal: sql<number>`coalesce(sum(debit_pesewas - credit_pesewas), 0)`,
  }).from(ledgerEntries).where(and(
    eq(ledgerEntries.schoolId, schoolId), eq(ledgerEntries.studentId, studentId)));
  return Number(r?.bal ?? 0);
}

export async function balancesFor(schoolId: string, studentIds: string[]) {
  if (!studentIds.length) return new Map<string, number>();
  const rows = await db.select({
    studentId: ledgerEntries.studentId,
    bal: sql<number>`coalesce(sum(debit_pesewas - credit_pesewas), 0)`,
  }).from(ledgerEntries)
    .where(and(eq(ledgerEntries.schoolId, schoolId), inArray(ledgerEntries.studentId, studentIds)))
    .groupBy(ledgerEntries.studentId);
  return new Map(rows.map((r) => [r.studentId, Number(r.bal)]));
}

export type ChildBill = {
  id: string; invoiceNo: string | null; termId: string; term: string; year: string; startsAt: string; dueDate: string | null; createdAt: Date;
  totalPesewas: number; paidPesewas: number;
  /** what this term itself cost: the total without what came from before */
  ownPesewas: number; broughtPesewas: number;
  /** still to pay ON THIS BILL. A debt that went onto a later bill is that bill's now: 0 here */
  owesPesewas: number; movedPesewas: number; movedTo: string | null;
};

/** A child's bills over the years, newest first, without counting a debt twice:
 *  what is left on an old bill is carried onto the next one, so adding the
 *  bills up is wrong. The balance is always the ledger's (studentBalance). */
export async function billsOf(schoolId: string, studentId: string): Promise<ChildBill[]> {
  const [rows, carried] = await Promise.all([
    db.select({ i: feeInvoices, term: terms.name, startsAt: terms.startsAt, year: academicYears.name }).from(feeInvoices)
      .innerJoin(terms, eq(terms.id, feeInvoices.termId)).innerJoin(academicYears, eq(academicYears.id, terms.yearId))
      .where(and(eq(feeInvoices.schoolId, schoolId), eq(feeInvoices.studentId, studentId))),
    db.select({ id: feeInvoiceLines.invoiceId, p: feeInvoiceLines.amountPesewas }).from(feeInvoiceLines)
      .innerJoin(feeInvoices, eq(feeInvoices.id, feeInvoiceLines.invoiceId))
      .where(and(eq(feeInvoices.schoolId, schoolId), eq(feeInvoices.studentId, studentId), eq(feeInvoiceLines.source, "carry_forward"))),
  ]);
  const brought = new Map(carried.map((c) => [c.id, c.p]));
  rows.sort((a, b) => b.startsAt.localeCompare(a.startsAt));
  return rows.map((r, n) => {
    const left = Math.max(0, r.i.totalPesewas - r.i.paidPesewas);
    // the nearest later bill that brought something forward took this debt with it
    const taker = left > 0 ? rows.slice(0, n).reverse().find((x) => (brought.get(x.i.id) ?? 0) > 0) : undefined;
    const b = brought.get(r.i.id) ?? 0;
    return { id: r.i.id, invoiceNo: r.i.invoiceNo, termId: r.i.termId, term: r.term, year: r.year, startsAt: r.startsAt, dueDate: r.i.dueDate, createdAt: r.i.createdAt,
      totalPesewas: r.i.totalPesewas, paidPesewas: r.i.paidPesewas, broughtPesewas: b, ownPesewas: r.i.totalPesewas - b,
      owesPesewas: taker ? 0 : left, movedPesewas: taker ? left : 0, movedTo: taker ? `${taker.term}, ${taker.year}` : null };
  });
}

/** The bill a payment belongs on: this one, or the later bill its debt moved to. */
export async function payableBill(schoolId: string, invoiceId: string): Promise<{ id: string; term: string; year: string } | null> {
  const [i] = await db.select({ s: feeInvoices.studentId }).from(feeInvoices).where(and(eq(feeInvoices.id, invoiceId), eq(feeInvoices.schoolId, schoolId)));
  if (!i) return null;
  const all = await billsOf(schoolId, i.s);
  const me = all.find((b) => b.id === invoiceId);
  if (!me?.movedTo) return null;
  const last = all.slice(0, all.indexOf(me)).reverse().find((b) => b.broughtPesewas > 0 && !b.movedTo) ?? all.find((b) => !b.movedTo);
  return last ? { id: last.id, term: last.term, year: last.year } : null;
}

/** Children who have left and still owe, with the bill to take the money on. */
export async function leaversOwing(schoolId: string) {
  const bal = sql<number>`sum(${ledgerEntries.debitPesewas} - ${ledgerEntries.creditPesewas})`;
  const rows = await db.select({ id: students.id, firstName: students.firstName, lastName: students.lastName, exitDate: students.exitDate, owes: bal })
    .from(students).innerJoin(ledgerEntries, eq(ledgerEntries.studentId, students.id))
    .where(and(eq(students.schoolId, schoolId), inArray(students.status, ["left", "alumni"])))
    .groupBy(students.id).having(sql`${bal} > 0`).orderBy(sql`${bal} desc`);
  if (!rows.length) return [];
  const last = await db.selectDistinctOn([feeInvoices.studentId], { s: feeInvoices.studentId, id: feeInvoices.id }).from(feeInvoices)
    .innerJoin(terms, eq(terms.id, feeInvoices.termId))
    .where(and(eq(feeInvoices.schoolId, schoolId), inArray(feeInvoices.studentId, rows.map((r) => r.id)))).orderBy(feeInvoices.studentId, desc(terms.startsAt));
  const bill = new Map(last.map((l) => [l.s, l.id]));
  return rows.map((r) => ({ ...r, owes: Number(r.owes), invoiceId: bill.get(r.id) ?? null }));
}

// ── generation: catalog + flags + scholarships + adjustments + arrears ──
/** `dryRun` computes what WOULD be billed (count, total, per child) and
 *  writes nothing — the confirm box shows those numbers before the real run. */
export async function generateInvoicesForTerm(school: {
  id: string; settings: unknown;
}, termId: string, byUserId: string, opts?: { dryRun?: boolean }) {
  const cfg = getFeesConfig(school.settings);
  const bills: { studentId: string; invoiceId: string; total: number; dueDate: string }[] = [];
  const [term] = await db.select().from(terms).where(eq(terms.id, termId));
  if (!term) return { created: 0, skipped: 0, totalPesewas: 0, bills };

  const [roster, cls, types, items, schols, grants, adjs, existing] = await Promise.all([
    db.select().from(students).where(and(
      eq(students.schoolId, school.id), eq(students.status, "active"))),
    db.select().from(classes).where(eq(classes.schoolId, school.id)),
    db.select().from(feeTypes).where(eq(feeTypes.schoolId, school.id)),
    db.select().from(feeItems).where(and(
      eq(feeItems.schoolId, school.id), eq(feeItems.termId, termId))),
    db.select().from(scholarships).where(and(
      eq(scholarships.schoolId, school.id), eq(scholarships.active, true))),
    db.select().from(studentScholarships).where(eq(studentScholarships.schoolId, school.id)),
    db.select().from(feeAdjustments).where(and(
      eq(feeAdjustments.schoolId, school.id), eq(feeAdjustments.termId, termId),
      eq(feeAdjustments.invoiced, false))),
    db.select({ studentId: feeInvoices.studentId }).from(feeInvoices).where(and(
      eq(feeInvoices.schoolId, school.id), eq(feeInvoices.termId, termId))),
  ]);
  const alreadyBilled = new Set(existing.map((e) => e.studentId));
  const levelOf = new Map(cls.map((c) => [c.id, c.levelId]));
  const typeById = new Map(types.map((t) => [t.id, t]));
  const scholById = new Map(schols.map((s) => [s.id, s]));
  const grantsBy = new Map<string, typeof grants>();
  for (const g of grants) {
    if (!grantsBy.has(g.studentId)) grantsBy.set(g.studentId, []);
    grantsBy.get(g.studentId)!.push(g);
  }
  const adjsBy = new Map<string, typeof adjs>();
  for (const a of adjs) {
    if (!adjsBy.has(a.studentId)) adjsBy.set(a.studentId, []);
    adjsBy.get(a.studentId)!.push(a);
  }
  // one-off types (admission…) bill once, ever — who has already carried one?
  const onceTypeIds = types.filter((t) => !t.recurring).map((t) => t.id);
  const onceBilled = onceTypeIds.length
    ? await db.select({ studentId: feeInvoices.studentId, feeTypeId: feeInvoiceLines.feeTypeId })
        .from(feeInvoiceLines)
        .innerJoin(feeInvoices, eq(feeInvoiceLines.invoiceId, feeInvoices.id))
        .where(and(eq(feeInvoiceLines.schoolId, school.id),
          inArray(feeInvoiceLines.feeTypeId, onceTypeIds)))
    : [];
  const onceSet = new Set(onceBilled.map((o) => `${o.studentId}:${o.feeTypeId}`));
  const balances = await balancesFor(school.id, roster.map((s) => s.id));

  const addDays = (iso: string, n: number) => {
    const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const defaultDue = addDays(term.startsAt, cfg.dueWeeks * 7);

  let created = 0, skipped = 0;
  for (const s of roster) {
    if (alreadyBilled.has(s.id) || !s.classId) { skipped++; continue; }
    const levelId = levelOf.get(s.classId);
    const myItems = items.filter((it) =>
      it.levelId === levelId && (!it.classId || it.classId === s.classId));
    type Line = { label: string; amount: number; source: string; feeTypeId?: string | null };
    const lines: Line[] = [];

    // arrears first — the balance the family already owes follows the child
    const arrears = balances.get(s.id) ?? 0;
    if (arrears > 0) lines.push({
      label: "Balance brought forward", amount: arrears, source: "carry_forward",
    });

    let dueDate = defaultDue;
    for (const it of myItems) {
      const t = typeById.get(it.feeTypeId);
      if (!t) continue;
      if (t.optional && t.kind === "transport" && !s.transportRider) continue;
      if (!t.recurring && onceSet.has(`${s.id}:${t.id}`)) continue;
      lines.push({ label: t.name, amount: it.amountPesewas, source: "item", feeTypeId: t.id });
      if (it.dueDate && it.dueDate < dueDate) dueDate = it.dueDate;
    }
    if (lines.every((l) => l.source === "carry_forward") && arrears <= 0) { skipped++; continue; }

    // scholarships subtract — percent applies to the applicable items' subtotal
    for (const g of grantsBy.get(s.id) ?? []) {
      const sc = scholById.get(g.scholarshipId);
      if (!sc) continue;
      const base = lines.filter((l) => l.source === "item" &&
        (!sc.feeTypeId || l.feeTypeId === sc.feeTypeId))
        .reduce((a, l) => a + l.amount, 0);
      const off = sc.kind === "percent" ? Math.round((base * sc.value) / 100) : Math.min(sc.value, base);
      if (off > 0) lines.push({ label: sc.name, amount: -off, source: "scholarship" });
    }
    // manual adjustments, signed
    for (const a of adjsBy.get(s.id) ?? [])
      lines.push({ label: a.reason, amount: a.amountPesewas, source: "adjustment" });

    const total = lines.reduce((a, l) => a + l.amount, 0);
    if (total <= 0 && arrears <= 0) { skipped++; continue; }

    const invoiceId = uid();
    bills.push({ studentId: s.id, invoiceId, total, dueDate });
    created++;
    if (opts?.dryRun) continue;
    const invoiceNo = `INV ${await nextDocNo(school.id, "invoice")}`;
    await db.insert(feeInvoices).values({
      id: invoiceId, schoolId: school.id, studentId: s.id, termId,
      invoiceNo, totalPesewas: total, dueDate,
    });
    await db.insert(feeInvoiceLines).values(lines.map((l, i) => ({
      id: uid(), schoolId: school.id, invoiceId, label: l.label,
      amountPesewas: l.amount, source: l.source, feeTypeId: l.feeTypeId ?? null, sortOrder: i,
    })));
    // the invoice's NEW charges hit the ledger; arrears are already there
    const fresh = total - Math.max(arrears, 0);
    if (fresh !== 0) await db.insert(ledgerEntries).values({
      id: uid(), schoolId: school.id, studentId: s.id, kind: "invoice",
      debitPesewas: Math.max(fresh, 0), creditPesewas: Math.max(-fresh, 0),
      refId: invoiceId, memo: `${invoiceNo} · ${term.name} bill`, createdBy: byUserId,
    });
    // mark this term's adjustments as consumed by this invoice
    const myAdjs = adjsBy.get(s.id) ?? [];
    if (myAdjs.length) await db.update(feeAdjustments)
      .set({ invoiced: true })
      .where(inArray(feeAdjustments.id, myAdjs.map((a) => a.id)));
  }
  return { created, skipped, totalPesewas: bills.reduce((a, b) => a + b.total, 0), bills };
}

// ── payments ───────────────────────────────────────────────────────────
export async function recordPaymentFor(school: { id: string }, opts: {
  invoiceId: string; amountPesewas: number; method: string; reference?: string;
  note?: string; byUserId?: string;
}) {
  const [inv] = await db.select().from(feeInvoices).where(and(
    eq(feeInvoices.id, opts.invoiceId), eq(feeInvoices.schoolId, school.id)));
  if (!inv || opts.amountPesewas <= 0) return null;
  const receiptNo = await nextDocNo(school.id, "receipt");
  const paymentId = uid();
  await db.insert(feePayments).values({
    id: paymentId, schoolId: school.id, invoiceId: inv.id,
    amountPesewas: opts.amountPesewas, method: opts.method,
    reference: opts.reference?.trim() || `pay_${paymentId}`,
    receiptNo, note: opts.note ?? null, recordedBy: opts.byUserId ?? null,
  });
  const paid = inv.paidPesewas + opts.amountPesewas;
  await db.update(feeInvoices).set({
    paidPesewas: paid, status: paid >= inv.totalPesewas ? "paid" : "part_paid",
  }).where(eq(feeInvoices.id, inv.id));
  await db.insert(ledgerEntries).values({
    id: uid(), schoolId: school.id, studentId: inv.studentId, kind: "payment",
    creditPesewas: opts.amountPesewas, refId: paymentId,
    memo: `Receipt ${receiptNo} · ${opts.method}`, createdBy: opts.byUserId ?? null,
  });
  return { paymentId, receiptNo, studentId: inv.studentId, balanceAfter: inv.totalPesewas - paid };
}

/** The guardian the office texts about money: the primary one, else the first with a phone. */
export async function payingGuardian(studentId: string) {
  const rows = await db.select({ id: guardians.id, name: guardians.name, phone: guardians.phone, isPrimary: studentGuardians.isPrimary })
    .from(studentGuardians)
    .innerJoin(guardians, eq(studentGuardians.guardianId, guardians.id))
    .where(eq(studentGuardians.studentId, studentId));
  const g = rows.find((r) => r.isPrimary && r.phone) ?? rows.find((r) => r.phone);
  return g ? { id: g.id, name: g.name, phone: g.phone } : null;
}

/** Text the parent a receipt right after a payment saves. Returns who was
 *  texted (and whether the wallet held it), or null when nobody has a phone
 *  on file. Logged as kind "receipt". */
export async function sendReceiptSms(school: { id: string; name: string; branding: { smsSenderId?: string } }, p: {
  studentId: string; amountPesewas: number; receiptNo: string; balanceAfter: number; paymentId?: string;
}) {
  const [s] = await db.select({ firstName: students.firstName, lastName: students.lastName })
    .from(students).where(eq(students.id, p.studentId));
  const g = await payingGuardian(p.studentId);
  if (!g || !s) return null;
  const { notify } = await import("@/messaging/notify");
  const r = await notify({
    school, to: { kind: "guardian", id: g.id }, kind: "receipt", url: "/fees",
    // the receipt itself goes by email and on Telegram; the sentence is the ping
    doc: p.paymentId ? { kind: "receipt", id: p.paymentId, name: `${p.receiptNo.replace(/\s/g, "-")}.pdf` } : undefined,
    vars: {
      amount: (p.amountPesewas / 100).toFixed(2), child: `${s.firstName} ${s.lastName}`,
      receiptNo: p.receiptNo, balance: (Math.max(0, p.balanceAfter) / 100).toFixed(2),
    },
  });
  return { name: g.name, held: r.held > 0 };
}

/** Void = the record stays, an offsetting ledger row corrects the money. */
export async function voidPaymentFor(school: { id: string }, paymentId: string, byUserId: string) {
  const [p] = await db.select().from(feePayments).where(and(
    eq(feePayments.id, paymentId), eq(feePayments.schoolId, school.id)));
  if (!p || p.voidedAt) return false;
  const [inv] = await db.select().from(feeInvoices).where(eq(feeInvoices.id, p.invoiceId));
  await db.update(feePayments)
    .set({ voidedBy: byUserId, voidedAt: new Date() })
    .where(eq(feePayments.id, paymentId));
  if (inv) {
    const paid = Math.max(0, inv.paidPesewas - p.amountPesewas);
    await db.update(feeInvoices).set({
      paidPesewas: paid,
      status: paid >= inv.totalPesewas ? "paid" : paid > 0 ? "part_paid" : "unpaid",
    }).where(eq(feeInvoices.id, inv.id));
  }
  await db.insert(ledgerEntries).values({
    id: uid(), schoolId: school.id, studentId: inv?.studentId ?? "", kind: "void",
    debitPesewas: p.amountPesewas, refId: paymentId,
    memo: `Receipt ${p.receiptNo ?? p.reference} voided`, createdBy: byUserId,
  });
  return true;
}

// ── defaulters: past due, still owing ──────────────────────────────────
export async function overdueInvoices(schoolId: string, termId: string, today: string) {
  return db.select().from(feeInvoices).where(and(
    eq(feeInvoices.schoolId, schoolId), eq(feeInvoices.termId, termId),
    inArray(feeInvoices.status, ["unpaid", "part_paid"]),
    lt(feeInvoices.dueDate, today)));
}
