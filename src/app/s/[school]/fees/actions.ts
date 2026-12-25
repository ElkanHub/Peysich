"use server";
import { schoolToday } from "@/core/clock";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db";
import {
  feeTypes, feeItems, feeInvoices, students, guardians, studentGuardians,
  scholarships, studentScholarships, feeAdjustments, levels, schools,
} from "@/db/schema";
import { requireModule, getCurrentTerm } from "@/core/school-context";
import { getWorkingTerm, requireWritableTerm, schoolWritable } from "@/core/terms";
import { canFeeAction, type FeeActionKey } from "@/core/access";
import { invalidateSchool } from "@/core/tenant";
import { uid } from "@/lib/utils";
import { withFlash } from "@/lib/flash";
import {
  generateInvoicesForTerm, recordPaymentFor, voidPaymentFor, overdueInvoices, sendReceiptSms,
} from "@/modules/fees/engine";
import { getFeesConfig, getRemindersSent, confirmTail, ghs } from "@/modules/fees/config";

/** Gate: signed-in fees admin AND granted this money action (Team & access). */
async function requireFees(slug: string, action?: FeeActionKey) {
  const ctx = await requireModule(slug, "fees", ["admin"]);
  if (action && !(await canFeeAction(ctx.school.id, ctx.user.id, ctx.user.role, action)))
    redirect(withFlash("/fees", "Your access doesn't cover that money action — ask a full admin under School settings.", { error: true }));
  return ctx;
}

const touch = (extra?: string) => {
  revalidatePath(`/fees`);
  revalidatePath(`/fees/setup`);
  if (extra) revalidatePath(extra);
};

// ── settings ───────────────────────────────────────────────────────────
/** The term new money records into, or back to the page with the reason. */
async function writableOr(school: { id: string; status: string }, back: string) {
  try { return await requireWritableTerm(school); }
  catch (e) { redirect(withFlash(back, (e as Error).message, { error: true })); }
}

/** The term whose amounts are being set. The amounts can be ready before the
 *  term starts; only bills and payments wait for its first day. */
async function pricingTerm(school: { id: string; status: string }, back: string) {
  const t = await getWorkingTerm(school.id);
  return t?.state === "upcoming" && schoolWritable(school.status) ? t : writableOr(school, back);
}

export async function saveFeesSettings(slug: string, f: FormData) {
  const { school } = await requireFees(slug, "catalog");
  const settings = {
    ...(school.settings as Record<string, unknown>),
    feesConfig: {
      channelsText: String(f.get("channelsText") ?? "").slice(0, 600),
      confirmPhone: String(f.get("confirmPhone") ?? "").slice(0, 30),
      dueWeeks: Math.max(1, Math.min(12, Number(f.get("dueWeeks")) || 4)),
      clearanceGate: ["warn", "block", "off"].includes(String(f.get("clearanceGate")))
        ? String(f.get("clearanceGate")) : "warn",
    },
  };
  await db.update(schools).set({ settings }).where(eq(schools.id, school.id));
  invalidateSchool(slug);
  touch("/settings");
  redirect(`/fees/setup?v=pay&flash=saved`);
}

// ── catalog: types ─────────────────────────────────────────────────────
export async function addFeeType(slug: string, f: FormData) {
  const { school } = await requireFees(slug, "catalog");
  const id = uid();
  await db.insert(feeTypes).values({
    id, schoolId: school.id, name: String(f.get("name")).trim(),
    kind: String(f.get("kind") || "other"),
    recurring: f.get("recurring") !== "once",
    optional: f.get("optional") === "on",
  });
  touch(); redirect(withFlash(`/fees/setup?f=${id}`, `${String(f.get("name")).trim()} added. Now type what each level pays.`));
}

export async function updateFeeType(slug: string, typeId: string, f: FormData) {
  const { school } = await requireFees(slug, "catalog");
  await db.update(feeTypes).set({
    name: String(f.get("name")).trim(),
    kind: String(f.get("kind") || "other"),
    recurring: f.get("recurring") !== "once",
    optional: f.get("optional") === "on",
  }).where(and(eq(feeTypes.id, typeId), eq(feeTypes.schoolId, school.id)));
  touch(); redirect(`/fees/setup?v=types&flash=saved`);
}

export async function deleteFeeType(slug: string, typeId: string) {
  const { school } = await requireFees(slug, "catalog");
  await db.delete(feeTypes).where(and(eq(feeTypes.id, typeId), eq(feeTypes.schoolId, school.id)));
  touch(); redirect(`/fees/setup?v=types&flash=done`);
}

// ── catalog: amounts per level ─────────────────────────────────────────
/** Every level's amount for one fee, saved together. Empty means the level does not pay it. */
export async function saveFeeAmounts(slug: string, feeTypeId: string, f: FormData) {
  const { school } = await requireFees(slug, "catalog");
  const back = `/fees/setup?f=${encodeURIComponent(feeTypeId)}`;
  const term = await pricingTerm(school, back);
  const [[type], lvs, now] = await Promise.all([
    db.select().from(feeTypes).where(and(eq(feeTypes.schoolId, school.id), eq(feeTypes.id, feeTypeId))),
    db.select({ id: levels.id, name: levels.name }).from(levels).where(eq(levels.schoolId, school.id)),
    db.select().from(feeItems).where(and(eq(feeItems.schoolId, school.id), eq(feeItems.termId, term.id), eq(feeItems.feeTypeId, feeTypeId), isNull(feeItems.classId))),
  ]);
  if (!type) redirect(withFlash("/fees/setup", "That fee was removed.", { error: true }));
  const has = new Map(now.map((i) => [i.levelId, i]));
  const want = lvs.filter((l) => f.has(`a_${l.id}`)).map((l) => ({ ...l, raw: String(f.get(`a_${l.id}`)).trim(), pesewas: Math.round(Number(f.get(`a_${l.id}`)) * 100) }));
  const bad = want.find((w) => w.raw && (!Number.isFinite(w.pesewas) || w.pesewas < 0));
  if (bad) redirect(withFlash(back, `The amount for ${bad.name} is not a number. Nothing was saved.`, { error: true }));
  let changed = 0;
  await db.transaction(async (tx) => {
    for (const w of want) {
      const old = has.get(w.id);
      if ((old?.amountPesewas ?? 0) === w.pesewas) continue;
      changed++;
      if (w.pesewas <= 0) await tx.delete(feeItems).where(eq(feeItems.id, old!.id));
      else if (old) await tx.update(feeItems).set({ amountPesewas: w.pesewas }).where(eq(feeItems.id, old.id));
      else await tx.insert(feeItems).values({ id: uid(), schoolId: school.id, feeTypeId, termId: term.id, levelId: w.id, amountPesewas: w.pesewas });
    }
  });
  touch(); redirect(withFlash(back, changed ? `${type.name} saved for ${changed} level${changed === 1 ? "" : "s"}. Bills already made keep their amounts.` : "Nothing had changed."));
}

/** Start the new term from the previous one — amounts copy, then adjust. */
export async function copyItemsFromTerm(slug: string, fromTermId: string) {
  const { school } = await requireFees(slug, "catalog");
  const term = await pricingTerm(school, "/fees/setup");
  if (fromTermId === term.id) redirect(`/fees/setup?flash=error`);
  const src = await db.select().from(feeItems).where(and(
    eq(feeItems.schoolId, school.id), eq(feeItems.termId, fromTermId)));
  for (const it of src) {
    await db.insert(feeItems).values({
      id: uid(), schoolId: school.id, feeTypeId: it.feeTypeId, termId: term.id,
      levelId: it.levelId, classId: it.classId, amountPesewas: it.amountPesewas,
    }).onConflictDoNothing();
  }
  touch(); redirect(`/fees/setup?flash=done`);
}

// ── scholarships ───────────────────────────────────────────────────────
export async function addScholarship(slug: string, f: FormData) {
  const { school } = await requireFees(slug, "catalog");
  await db.insert(scholarships).values({
    id: uid(), schoolId: school.id, name: String(f.get("name")).trim(),
    kind: f.get("kind") === "fixed" ? "fixed" : "percent",
    value: f.get("kind") === "fixed"
      ? Math.round(Number(f.get("value")) * 100)
      : Math.max(1, Math.min(100, Number(f.get("value")) || 0)),
    feeTypeId: String(f.get("feeTypeId") || "") || null,
  });
  touch(); redirect(`/fees/setup?v=discounts&flash=saved`);
}

export async function deleteScholarship(slug: string, id: string) {
  const { school } = await requireFees(slug, "catalog");
  await db.delete(scholarships).where(and(eq(scholarships.id, id), eq(scholarships.schoolId, school.id)));
  touch(); redirect(`/fees/setup?v=discounts&flash=done`);
}

export async function grantScholarship(slug: string, studentId: string, f: FormData) {
  const { school, user } = await requireFees(slug, "catalog");
  const scholarshipId = String(f.get("scholarshipId"));
  if (!scholarshipId) redirect(`/students/${studentId}?tab=fees&flash=error`);
  await db.insert(studentScholarships).values({
    schoolId: school.id, studentId, scholarshipId,
    note: String(f.get("note") || "") || null, grantedBy: user.name,
  }).onConflictDoNothing();
  touch(`/students/${studentId}`);
  redirect(`/students/${studentId}?tab=fees&flash=saved`);
}

export async function revokeScholarship(slug: string, studentId: string, scholarshipId: string) {
  const { school } = await requireFees(slug, "catalog");
  await db.delete(studentScholarships).where(and(
    eq(studentScholarships.schoolId, school.id),
    eq(studentScholarships.studentId, studentId),
    eq(studentScholarships.scholarshipId, scholarshipId)));
  touch(`/students/${studentId}`);
  redirect(`/students/${studentId}?tab=fees&flash=done`);
}

// ── per-child flags & adjustments ──────────────────────────────────────
export async function setTransportRider(slug: string, studentId: string, f: FormData) {
  const { school } = await requireFees(slug, "catalog");
  await db.update(students).set({ transportRider: f.get("rider") === "on" })
    .where(and(eq(students.id, studentId), eq(students.schoolId, school.id)));
  touch(`/students/${studentId}`);
  redirect(`/students/${studentId}?tab=fees&flash=saved`);
}

export async function addAdjustment(slug: string, studentId: string, f: FormData) {
  const { school, user } = await requireFees(slug, "catalog");
  const term = await writableOr(school, `/students/${studentId}?tab=fees`);
  const amount = Math.round(Math.abs(Number(f.get("amountGhs"))) * 100) * (f.get("way") === "off" ? -1 : 1);
  const reason = String(f.get("reason") ?? "").trim();
  if (!amount || !reason) redirect(withFlash(`/students/${studentId}?tab=fees`, "Say how much, and why.", { error: true }));
  await db.insert(feeAdjustments).values({
    id: uid(), schoolId: school.id, studentId, termId: term.id,
    amountPesewas: amount, reason, createdBy: user.name,
  });
  // if this term's invoice already exists, apply it now as a visible new line
  const [inv] = await db.select().from(feeInvoices).where(and(
    eq(feeInvoices.studentId, studentId), eq(feeInvoices.termId, term.id)));
  if (inv) {
    const { feeInvoiceLines, ledgerEntries } = await import("@/db/schema");
    await db.insert(feeInvoiceLines).values({
      id: uid(), schoolId: school.id, invoiceId: inv.id, label: reason,
      amountPesewas: amount, source: "adjustment", sortOrder: 99,
    });
    const total = inv.totalPesewas + amount;
    await db.update(feeInvoices).set({
      totalPesewas: total,
      status: inv.paidPesewas >= total ? "paid" : inv.paidPesewas > 0 ? "part_paid" : "unpaid",
    }).where(eq(feeInvoices.id, inv.id));
    await db.insert(ledgerEntries).values({
      id: uid(), schoolId: school.id, studentId, kind: "adjustment",
      debitPesewas: Math.max(amount, 0), creditPesewas: Math.max(-amount, 0),
      refId: inv.id, memo: reason, createdBy: user.id,
    });
    await db.update(feeAdjustments).set({ invoiced: true })
      .where(and(eq(feeAdjustments.studentId, studentId), eq(feeAdjustments.termId, term.id),
        eq(feeAdjustments.reason, reason)));
  }
  touch(`/students/${studentId}`);
  redirect(`/students/${studentId}?tab=fees&flash=saved`);
}

// ── generation ─────────────────────────────────────────────────────────
/** Create this term's bills, then tell each parent by SMS. */
export async function generateInvoices(slug: string) {
  const { school, user } = await requireFees(slug, "generate");
  const term = await writableOr(school, "/fees");
  const r = await generateInvoicesForTerm(school, term.id, user.id);
  touch();
  if (!r.created) redirect(withFlash("/fees", "Every child already has a bill for this term. Nothing new to create."));
  const gs = await db.select({ id: guardians.id, phone: guardians.phone, sid: studentGuardians.studentId, isPrimary: studentGuardians.isPrimary })
    .from(studentGuardians)
    .innerJoin(guardians, eq(studentGuardians.guardianId, guardians.id))
    .where(inArray(studentGuardians.studentId, r.bills.map((b) => b.studentId)));
  const confirm = confirmTail(getFeesConfig(school.settings));
  const { notifyMany, sentSentence } = await import("@/messaging/notify");
  const seen = new Set<string>();
  const sms = await notifyMany(school, r.bills.flatMap((b) => {
    const g = gs.find((x) => x.sid === b.studentId && x.isPrimary) ?? gs.find((x) => x.sid === b.studentId);
    if (!g || seen.has(g.phone)) return [];
    seen.add(g.phone);
    return [{
      to: { kind: "guardian" as const, id: g.id }, kind: "bill" as const, url: "/fees",
      vars: { term: term.name, amount: ghs(b.total), due: b.dueDate, confirm },
    }];
  }));
  redirect(withFlash("/fees", `${r.created} bill${r.created === 1 ? "" : "s"} created. ${sentSentence(sms) || "Parents told."}`));
}

// ── collection ─────────────────────────────────────────────────────────
export async function recordPayment(slug: string, invoiceId: string, f: FormData) {
  const { school, user } = await requireFees(slug, "record");
  const amount = Math.round(Number(f.get("amountGhs")) * 100);
  const method = String(f.get("method") || "cash");
  const reference = String(f.get("reference") || "").trim();
  const back = `/fees/invoice/${invoiceId}`;
  if (!(amount > 0)) redirect(withFlash(back, "Type an amount above zero — nothing was saved.", { error: true }));
  if (method !== "cash" && !reference)
    redirect(withFlash(back, `A ${method === "momo" ? "MoMo" : "bank"} payment needs its reference — nothing was saved.`, { error: true }));
  // a debt that moved to a later bill is paid there, or both bills would show it
  const { payableBill } = await import("@/modules/fees/engine");
  const moved = await payableBill(school.id, invoiceId);
  const r = await recordPaymentFor(school, {
    invoiceId: moved?.id ?? invoiceId, amountPesewas: amount, method,
    reference: reference || undefined,
    note: String(f.get("note") || "") || undefined,
    byUserId: user.id,
  });
  touch(back);
  if (!r) redirect(withFlash(back, "That bill could not be found — nothing was saved.", { error: true }));
  const texted = await sendReceiptSms(school, { ...r, amountPesewas: amount });
  redirect(withFlash(`/fees/receipt/${r.paymentId}`,
    `Payment of ${ghs(amount)} saved. ${!texted ? "No phone on file, so no receipt SMS."
      : texted.held ? `Receipt SMS to ${texted.name} not sent — not enough messaging balance. Top up under Billing.`
        : `Receipt SMS sent to ${texted.name}.`}`, { art: "paid" }));
}

export async function voidPayment(slug: string, paymentId: string) {
  const { school, user } = await requireFees(slug, "voidPay");
  const ok = await voidPaymentFor(school, paymentId, user.id);
  touch(`/fees/receipt/${paymentId}`);
  redirect(withFlash(`/fees/receipt/${paymentId}`,
    ok ? "Receipt voided. The money is back on the child's balance." : "That receipt is already void.", { error: !ok }));
}

// ── papers out ─────────────────────────────────────────────────────────
/** Send this exact invoice to the child's family: the PDF by email and on
 *  Telegram, an SMS saying it has arrived, and in the app. */
export async function emailInvoice(slug: string, invoiceId: string) {
  const { school } = await requireFees(slug);
  const { loadInvoiceDoc } = await import("@/modules/fees/docs");
  const d = await loadInvoiceDoc(school, invoiceId);
  if (!d) redirect(withFlash("/fees", "That bill could not be found.", { error: true }));
  const gs = await db.select({ id: guardians.id }).from(studentGuardians)
    .innerJoin(guardians, eq(studentGuardians.guardianId, guardians.id))
    .where(eq(studentGuardians.studentId, d.student.id));
  if (!gs.length) redirect(withFlash(`/fees/invoice/${invoiceId}`, "No guardian is linked to this child yet — add one under Guardians first.", { error: true }));
  const cfg = getFeesConfig(school.settings);
  const balance = (Math.max(0, d.invoice.totalPesewas - d.invoice.paidPesewas) / 100).toFixed(2);
  const html = `
    <div style="font-family:system-ui,sans-serif;max-width:560px;margin:0 auto">
      <h2 style="margin:0 0 4px">${school.name}</h2>
      <p style="margin:0 0 14px;color:#6b7280;font-size:13px">Fee invoice for ${d.student.firstName} ${d.student.lastName} — ${d.termName}, ${d.yearName}</p>
      <p style="font-size:15px">The attached PDF is the full invoice, exactly as it prints at the school.
        Balance due: <b>GHS ${balance}</b>${d.invoice.dueDate ? ` by <b>${d.invoice.dueDate}</b>` : ""}.</p>
      <div style="border:1.5px solid #b45309;border-radius:8px;padding:12px;font-size:13px;margin:14px 0">
        <b style="color:#b45309">⚠ Before you send money electronically:</b> confirm any payment number with the school
        ${cfg.confirmPhone ? `by calling <b>${cfg.confirmPhone}</b>` : "directly"} first. ${school.name} never changes its
        payment numbers by SMS or email — and SchoolSpec never collects school fees on a school's behalf.
      </div>
      <p style="color:#9aa1ab;font-size:12px">Sent by ${school.name} via SchoolSpec.</p>
    </div>`;
  const { notifyMany, sentSentence } = await import("@/messaging/notify");
  const { schoolUrl } = await import("@/messaging/render");
  const r = await notifyMany(school, gs.map((g) => ({
    to: { kind: "guardian" as const, id: g.id }, kind: "invoice_ready" as const,
    vars: { child: `${d.student.firstName} ${d.student.lastName}`, term: d.termName, amount: balance, due: d.invoice.dueDate ? `, due ${d.invoice.dueDate}` : "" },
    url: "/fees", link: schoolUrl(slug, "/fees"),
    doc: { kind: "invoice" as const, id: invoiceId, name: `${(d.invoice.invoiceNo ?? "invoice").replace(/\s/g, "-")}.pdf` },
    email: { subject: `${school.name} — fee invoice (${d.termName})`, html },
  })));
  touch(`/fees/invoice/${invoiceId}`);
  const reached = r.sent + r.free;
  redirect(withFlash(`/fees/invoice/${invoiceId}`,
    reached ? `Invoice sent. ${sentSentence(r, "parents")}` : sentSentence(r) || "Nobody could be reached — no phone, email or Telegram on the guardian records.", { error: !reached }));
}

export async function sendFeeReminders(slug: string) {
  const { school } = await requireFees(slug);
  const term = await getCurrentTerm(school.id);
  const back = "/fees?tab=reminders";
  if (!term) redirect(withFlash(back, "No current term — set one under Settings first.", { error: true }));
  const last = getRemindersSent(school.settings);
  if (last && last.at.toDateString() === new Date().toDateString())
    redirect(withFlash(back, "Reminders already went out today. Try again tomorrow.", { error: true }));
  const today = schoolToday(school);
  const due = await overdueInvoices(school.id, term.id, today);
  if (!due.length) redirect(withFlash(back, "Nobody is past the due date — no reminders to send."));
  const gs = await db.select({ id: guardians.id, sid: studentGuardians.studentId })
    .from(studentGuardians)
    .innerJoin(guardians, eq(studentGuardians.guardianId, guardians.id))
    .where(inArray(studentGuardians.studentId, due.map((i) => i.studentId)));
  const balance = new Map(due.map((i) => [i.studentId, i.totalPesewas - i.paidPesewas]));
  const confirm = confirmTail(getFeesConfig(school.settings));
  const { notifyMany, sentSentence } = await import("@/messaging/notify");
  const sms = await notifyMany(school, gs.map((g) => ({
    to: { kind: "guardian" as const, id: g.id }, kind: "reminder" as const, url: "/fees",
    vars: { amount: ((balance.get(g.sid) ?? 0) / 100).toFixed(2), confirm },
  })));
  if (!sms.sent && !sms.free && !sms.held) redirect(withFlash(back, sentSentence(sms) || "Nobody has a phone on file. No reminders sent.", { error: true }));
  const at = new Date();
  await db.update(schools).set({
    settings: { ...(school.settings as Record<string, unknown>), feeRemindersSent: { at: at.toISOString(), n: sms.sent + sms.free + sms.held, waiting: sms.held } },
  }).where(eq(schools.id, school.id));
  invalidateSchool(slug);
  touch();
  redirect(withFlash(back, sentSentence(sms)));
}
