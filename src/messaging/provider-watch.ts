import { and, eq, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { outbox, schools, walletLedger } from "@/db/schema";
import { sendEmail } from "@/lib/notify";
import { uid } from "@/lib/utils";
import { opsAlert, WAITING_FOR_CREDIT } from "./outbox";
import { mnotifyBalance, mnotifyConfigured } from "./providers/mnotify";
import { getSettings, setSetting } from "./settings";
import { smsParts } from "./sms-parts";
import { getPrices, liveSince, smsFor } from "./wallet";

/** mNotify cannot top itself up, so the app watches it. The schools' wallets
 *  are only numbers in our ledger; the SMS themselves come out of SchoolSpec's
 *  one mNotify account. This compares the two: mNotify credit (in SMS) against
 *  what every school has prepaid (in SMS), and rings the operator before the
 *  account runs short. */

export type Coverage = {
  configured: boolean;
  credit: number | null;      // SMS left on mNotify (null = not read)
  checkedAt: Date | null;
  prepaid: number;            // SMS the schools have paid for and not used
  spare: number | null;       // credit − prepaid
  perDay: number;             // SMS parts sent a day, last 7 days
  daysLeft: number | null;    // credit ÷ perDay
  waiting: number;            // SMS waiting for mNotify credit
  threshold: number;          // alert below this much spare
  schools: { id: string; name: string; balance: number; sms: number; used30: number }[];
};

const HOUR = 3600000;

/** Every number on the console's coverage panel, from the stored reading. */
export async function coverage(): Promise<Coverage> {
  const since7 = new Date(Date.now() - 7 * 86400000), since30 = new Date(Date.now() - 30 * 86400000);
  const live = await liveSince();
  const [settings, prices, balances, used30, [week], [wait]] = await Promise.all([
    getSettings(), getPrices(),
    // each school's balance as it sees it: after go-live, from go-live on (test schools keep all —
    // their SMS still draw on the one real mNotify account)
    db.select({ id: schools.id, name: schools.name, balance: sql<number>`coalesce(sum(${walletLedger.pesewas}), 0)` })
      .from(schools).leftJoin(walletLedger, and(eq(walletLedger.schoolId, schools.id),
        live ? sql`(${schools.isTest} or ${walletLedger.createdAt} >= ${live.toISOString()})` : undefined))
      .groupBy(schools.id, schools.name),
    db.select({ id: outbox.schoolId, n: sql<number>`coalesce(sum(${outbox.parts}), 0)` }).from(outbox)
      .where(and(eq(outbox.channel, "sms"), eq(outbox.plane, "school"), gte(outbox.sentAt, since30))).groupBy(outbox.schoolId),
    db.select({ n: sql<number>`coalesce(sum(${outbox.parts}), 0)` }).from(outbox)
      .where(and(eq(outbox.channel, "sms"), gte(outbox.sentAt, since7))),
    db.select({ n: sql<number>`count(*)` }).from(outbox)
      .where(and(eq(outbox.channel, "sms"), eq(outbox.status, "queued"), eq(outbox.error, WAITING_FOR_CREDIT))),
  ]);
  const price = prices.sms.pricePesewas;
  const used = new Map(used30.map((u) => [u.id, Number(u.n)]));
  const list = balances.map((b) => ({
    id: b.id, name: b.name, balance: Number(b.balance), sms: smsFor(Number(b.balance), price), used30: used.get(b.id) ?? 0,
  })).sort((a, b) => b.used30 - a.used30 || b.balance - a.balance);
  const prepaid = list.reduce((a, s) => a + s.sms, 0);
  const credit = settings.sms_balance !== "" && Number.isFinite(Number(settings.sms_balance)) ? Number(settings.sms_balance) : null;
  const perDay = Math.round(Number(week?.n ?? 0) / 7);
  return {
    configured: mnotifyConfigured(), credit,
    checkedAt: settings.sms_balance_at ? new Date(settings.sms_balance_at) : null,
    prepaid, spare: credit == null ? null : credit - prepaid, perDay,
    daysLeft: credit == null || perDay === 0 ? null : Math.floor(credit / perDay),
    waiting: Number(wait?.n ?? 0), threshold: Number(settings.sms_alert_spare) || 0, schools: list,
  };
}

/** Read the mNotify balance (hourly, from the minute worker, or now when
 *  `force`) and ring the operator when it is short: less spare than the
 *  threshold, or under three days at the current pace. Rings every six hours
 *  at most, on Telegram, by SMS to the ops phone, and by email to OPS_EMAIL. */
export async function watchProvider(force = false) {
  if (!mnotifyConfigured()) return null;
  const s = await getSettings();
  if (!force && s.sms_balance_at && Date.now() - +new Date(s.sms_balance_at) < HOUR) return null;
  const raw = await mnotifyBalance();
  await setSetting("sms_balance_at", new Date().toISOString());
  if (raw == null || !Number.isFinite(Number(raw))) return null;
  await setSetting("sms_balance", String(Math.floor(Number(raw))));

  const c = await coverage();
  const short = (c.spare != null && c.spare < c.threshold) || (c.daysLeft != null && c.daysLeft < 3);
  if (!short || (s.sms_alert_at && Date.now() - +new Date(s.sms_alert_at) < 6 * HOUR)) return c;
  await setSetting("sms_alert_at", new Date().toISOString());
  const text = `SchoolSpec: mNotify SMS credit is low — ${c.credit?.toLocaleString()} SMS left, schools have prepaid ${
    c.prepaid.toLocaleString()}${c.daysLeft != null ? `, about ${c.daysLeft} days at the current pace` : ""}. Top up mNotify.`;
  await opsAlert(text);
  if (s.ops_phone && (c.credit ?? 0) > 0) {
    // straight onto the outbox: the platform pays, nothing touches a school's wallet
    await db.insert(outbox).values({ id: uid(), plane: "platform", kind: "ops-alert", channel: "sms", to: s.ops_phone,
      body: text, parts: smsParts(text), pricePesewas: 0, nextTryAt: new Date() });
  }
  if (process.env.OPS_EMAIL) await sendEmail(process.env.OPS_EMAIL, "mNotify SMS credit is low", `<p>${text}</p>`).catch(() => {});
  return c;
}
