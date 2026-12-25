import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { outbox, priceSettings, walletLedger } from "@/db/schema";
import { uid } from "@/lib/utils";
import { SMS_COST_PESEWAS } from "@/lib/sms-cost";
import { getSettings } from "./settings";

/** The school's prepaid messaging wallet (docs/MESSAGING_SETUP.md §0).
 *  Balance = SUM(wallet_ledger.pesewas); nothing else holds a balance. */

// The overdraft limit and the starting credit are console settings (./settings.ts).
export const MIN_TOPUP_PESEWAS = 2000;       // GHS 20
export const TOPUP_PRESETS_GHS = [20, 50, 100, 200];
export const LOW_BALANCE_PESEWAS = 2000;     // the banner shows under this

/** SMS is the one paid channel (mNotify); the rest are free. Old outbox rows
 *  may still say "whatsapp" — pages that list history name it, nothing sends it. */
export type Channel = "sms" | "telegram" | "push" | "email";
export const CHANNELS: Channel[] = ["sms", "telegram", "push", "email"];

/** Seed prices, whole pesewas. 5p an SMS part to the school; mNotify costs
 *  us 2.7–3.5p by bundle size (3p at the GHS 200–500 bundles). Both are
 *  editable in Platform Settings. */
const DEFAULT_PRICES: Record<Channel, { pricePesewas: number; costPesewas: number }> = {
  sms: { pricePesewas: SMS_COST_PESEWAS, costPesewas: 3 },
  telegram: { pricePesewas: 0, costPesewas: 0 },
  push: { pricePesewas: 0, costPesewas: 0 },
  email: { pricePesewas: 0, costPesewas: 0 },
};

export const ghs = (p: number) =>
  `GHS ${(p / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Price per channel; seeds the table from the defaults the first time it is read. */
export async function getPrices(): Promise<Record<Channel, { pricePesewas: number; costPesewas: number }>> {
  let rows = await db.select().from(priceSettings);
  if (!rows.length) {
    await db.insert(priceSettings)
      .values(CHANNELS.map((channel) => ({ channel, ...DEFAULT_PRICES[channel] })))
      .onConflictDoNothing();
    rows = await db.select().from(priceSettings);
  }
  const out = { ...DEFAULT_PRICES };
  for (const r of rows) if (r.channel in out) out[r.channel as Channel] = { pricePesewas: r.pricePesewas, costPesewas: r.costPesewas };
  return out;
}

export async function setPrice(channel: Channel, pricePesewas: number, costPesewas: number) {
  await db.insert(priceSettings).values({ channel, pricePesewas, costPesewas, effectiveFrom: new Date() })
    .onConflictDoUpdate({ target: priceSettings.channel, set: { pricePesewas, costPesewas, effectiveFrom: new Date() } });
}

/** The balance. After go-live (core/money-scope.ts) a real school's balance
 *  counts only what was recorded from go-live on — the test money before it
 *  is gone. A test school keeps everything. */
export async function getBalance(schoolId: string): Promise<number> {
  const live = await liveSince();
  const [r] = await db.select({ n: sql<number>`coalesce(sum(${walletLedger.pesewas}), 0)` })
    .from(walletLedger).where(and(eq(walletLedger.schoolId, schoolId), live
      ? sql`(${walletLedger.createdAt} >= ${live.toISOString()} or ${walletLedger.schoolId} in (select id from schools where is_test))`
      : undefined));
  return Number(r?.n ?? 0);
}

/** When real money started, or null while everything is still test money. */
export async function liveSince(): Promise<Date | null> {
  const v = (await getSettings()).money_live_since;
  const d = v ? new Date(v) : null;
  return d && !Number.isNaN(+d) ? d : null;
}

/** GHS 20 on sign-up. Idempotent by the `start_<schoolId>` reference. */
export async function grantStartingCredit(schoolId: string) {
  const pesewas = Number((await getSettings()).starting_credit_pesewas) || 0;
  if (pesewas <= 0) return;
  await db.insert(walletLedger).values({
    id: uid(), schoolId, kind: "starting_credit", pesewas,
    reference: `start_${schoolId}`, note: "Starting credit",
  }).onConflictDoNothing();
}

/** One-off for schools that existed before the wallet: credit them the first
 *  time their Messaging card renders, only if the ledger is empty. */
export async function ensureStartingCredit(schoolId: string) {
  const [r] = await db.select({ n: sql<number>`count(*)` }).from(walletLedger)
    .where(eq(walletLedger.schoolId, schoolId));
  if (Number(r?.n ?? 0) === 0) await grantStartingCredit(schoolId);
}

/** A Paystack top-up. Idempotent by reference (webhook and callback both call it).
 *  `pesewas` is the credit (the bundle), not what Paystack charged — the fee
 *  rode on top. Returns true when this call added the money; it then sends
 *  any SMS that were held for an empty wallet. */
export async function creditTopUp(schoolId: string, pesewas: number, reference: string) {
  if (!(pesewas > 0)) return false;
  const r = await db.insert(walletLedger).values({
    id: uid(), schoolId, kind: "topup", pesewas, reference, note: "Top-up by Paystack",
  }).onConflictDoNothing().returning({ id: walletLedger.id });
  if (!r.length) return false;
  await (await import("./platform")).onTopUp(schoolId, pesewas); // the receipt, once
  await (await import("./notify")).releaseHeld(schoolId);
  return true;
}

export async function addManualCredit(schoolId: string, pesewas: number, note: string, createdBy: string) {
  await db.insert(walletLedger).values({ id: uid(), schoolId, kind: "manual", pesewas, note, createdBy });
  if (pesewas > 0) await (await import("./notify")).releaseHeld(schoolId);
}

/** Paystack's fee rides on top of a top-up (Paystack's own formula:
 *  price / (1 − fee) + 1 pesewa), so the school's GHS 20 bundle credits GHS 20
 *  and SchoolSpec still receives GHS 20 after the fee. */
export function withPaystackFee(pesewas: number, feeBps: number) {
  const bps = Math.min(Math.max(Math.round(feeBps) || 0, 0), 2000);
  const charge = bps ? Math.ceil((pesewas * 10000) / (10000 - bps)) + 1 : pesewas;
  return { charge, fee: charge - pesewas };
}

/** SMS a sum of pesewas buys at a price per part. */
export const smsFor = (pesewas: number, smsPrice: number) => smsPrice > 0 ? Math.floor(Math.max(pesewas, 0) / smsPrice) : 0;

/** The wallet reference on Paystack: `wal-<credit pesewas>-<id>` — the credit
 *  rides in the reference so the callback page can credit without a lookup. */
export const topUpReference = (pesewas: number) => `wal-${pesewas}-${uid()}`; // Paystack allows letters, digits, - . =
export const topUpAmountFromReference = (ref: string) => {
  const m = /^wal[-_](\d+)[-_]/.exec(ref); // both spellings: references from before the dash
  return m ? Number(m[1]) : 0;
};

/** What a batch of SMS will cost, and whether the wallet covers it. */
export async function quoteSms(schoolId: string, messages: number, partsEach = 1) {
  const [prices, balance] = await Promise.all([getPrices(), getBalance(schoolId)]);
  const costPesewas = messages * partsEach * prices.sms.pricePesewas;
  return {
    costPesewas, balance, unitPesewas: prices.sms.pricePesewas,
    enough: balance >= costPesewas,
    after: balance - costPesewas,
    shortfallGhs: Math.max(MIN_TOPUP_PESEWAS, costPesewas - balance) / 100,
  };
}

/** The confirm-box sentence for a paid send (SIMPLE_STEPS §0: numbers in the question). */
export function costSentence(q: Awaited<ReturnType<typeof quoteSms>>, reachesApp = false) {
  if (q.enough) return `It costs ${ghs(q.costPesewas)}. Balance after ${ghs(q.after)}.`;
  const need = Math.ceil(q.shortfallGhs);
  return reachesApp
    ? `It costs ${ghs(q.costPesewas)} and your SMS balance is too low. Parents on the app get it now, free. The SMS wait, and send by themselves once you top up GHS ${need}.`
    : `It costs ${ghs(q.costPesewas)} and your SMS balance is too low. The SMS wait, and send by themselves once you top up GHS ${need}.`;
}

/** Usage since a date, for the Messaging card: by channel and by kind.
 *  Held and failed sends are counted apart — nothing left the wallet for them. */
export async function usageSince(schoolId: string, since: Date) {
  const rows = await db.select({
    kind: outbox.kind, channel: outbox.channel, status: outbox.status, n: sql<number>`count(*)`,
    parts: sql<number>`coalesce(sum(${outbox.parts}), 0)`,
    pesewas: sql<number>`coalesce(sum(${outbox.pricePesewas}), 0)`,
  }).from(outbox)
    .where(and(eq(outbox.schoolId, schoolId), eq(outbox.plane, "school"), gte(outbox.createdAt, since)))
    .groupBy(outbox.kind, outbox.channel, outbox.status);
  const channels: Record<Channel, { n: number; pesewas: number }> = {
    sms: { n: 0, pesewas: 0 }, telegram: { n: 0, pesewas: 0 },
    push: { n: 0, pesewas: 0 }, email: { n: 0, pesewas: 0 },
  };
  const byKind = new Map<string, number>();
  let held = 0;
  for (const r of rows) {
    if (r.status === "held") { held += Number(r.n); continue; }
    if (r.status === "failed" || !(r.channel in channels)) continue;
    const c = channels[r.channel as Channel];
    c.n += r.channel === "sms" ? Number(r.parts) : Number(r.n); // SMS is counted and charged in parts
    c.pesewas += Number(r.pesewas);
    if (r.channel === "sms") byKind.set(r.kind, (byKind.get(r.kind) ?? 0) + Number(r.n));
  }
  return { channels, held, byKind: [...byKind].sort((a, b) => b[1] - a[1]) };
}

/** SMS held for an empty wallet in the last week — the ones a top-up sends. */
export async function heldCount(schoolId: string) {
  const since = new Date(Date.now() - 7 * 86400000);
  const [r] = await db.select({ n: sql<number>`count(*)` }).from(outbox)
    .where(and(eq(outbox.schoolId, schoolId), eq(outbox.plane, "school"), eq(outbox.status, "held"),
      eq(outbox.channel, "sms"), gte(outbox.createdAt, since)));
  return Number(r?.n ?? 0);
}

/** SMS parts the school sends a day, over the last two weeks — for "lasts about". */
export async function smsPace(schoolId: string) {
  const since = new Date(Date.now() - 14 * 86400000);
  const [r] = await db.select({ n: sql<number>`coalesce(sum(${outbox.parts}), 0)` }).from(outbox)
    .where(and(eq(outbox.schoolId, schoolId), eq(outbox.plane, "school"), eq(outbox.channel, "sms"), gte(outbox.createdAt, since)));
  return Number(r?.n ?? 0) / 14;
}

/** "about 3 weeks" from an SMS count and a daily pace; null when there is no pace yet. */
export function lastsFor(sms: number, perDay: number): string | null {
  if (!(perDay > 0)) return null;
  const days = sms / perDay;
  if (days < 1) return "less than a day";
  if (days < 14) return `about ${Math.floor(days)} day${Math.floor(days) === 1 ? "" : "s"}`;
  if (days < 60) return `about ${Math.floor(days / 7)} weeks`;
  return `about ${Math.floor(days / 30)} months`;
}

export async function ledgerRows(schoolId: string, limit = 200) {
  return db.select().from(walletLedger).where(eq(walletLedger.schoolId, schoolId))
    .orderBy(desc(walletLedger.createdAt)).limit(limit);
}
