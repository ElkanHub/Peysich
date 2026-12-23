import { normContact, outsideLimit } from "@/core/clock";
import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { outbox, walletLedger } from "@/db/schema";
import { sendEmail } from "@/lib/notify";
import { pushEnabled, pushToUsers } from "@/lib/push";
import { uid } from "@/lib/utils";
import { mnotifyBalance, mnotifyConfigured, sendMnotify } from "./providers/mnotify";
import { sendTelegram, sendTelegramDocument, telegramConfigured } from "./providers/telegram";
import { docBuffer } from "./docs";
import { getSettings, setSetting } from "./settings";

/** The background half of the door (docs/MESSAGING_BUILD_PLAN.md §3).
 *  notify() writes outbox rows; this sends them — a few inline right after
 *  the write, the rest by the minute worker (/api/cron/outbox). Three tries
 *  with backoff; a send that fails for good is refunded to the wallet. An SMS
 *  that fails because the mNotify account is out of credit is not a failure:
 *  it waits (WAITING_FOR_CREDIT) and goes as soon as the account is topped up. */

export type OutboxRow = typeof outbox.$inferSelect;

const MAX_ATTEMPTS = 3;
const BACKOFF_MINUTES = [1, 5, 15];
const CLAIM_MINUTES = 10; // a claimed row that never finished is retried after this
const minutes = (n: number) => new Date(Date.now() + n * 60000);
/** The error text on an SMS waiting for SchoolSpec to top up mNotify. */
export const WAITING_FOR_CREDIT = "Waiting for SMS credit at mNotify";

const configured = (r: OutboxRow) =>
  r.channel === "sms" ? mnotifyConfigured()
    : r.channel === "telegram" ? telegramConfigured(r.meta.bot ?? "school")
      : r.channel === "push" ? pushEnabled
        : r.channel === "email" ? !!process.env.RESEND_API_KEY
          : false; // a channel that no longer exists (old WhatsApp rows) never sends

async function deliver(r: OutboxRow): Promise<{ providerId?: string }> {
  switch (r.channel) {
    case "sms": return sendMnotify({ to: r.to, body: r.body }); // the shared sender: MNOTIFY_SENDER_ID
    case "telegram": {
      const file = r.meta.doc && r.schoolId ? await docBuffer(r.schoolId, r.meta.doc) : null;
      return file
        ? sendTelegramDocument({ bot: r.meta.bot, chatId: r.to, caption: r.body, file, filename: r.meta.doc!.name })
        : sendTelegram({ bot: r.meta.bot, chatId: r.to, text: r.body });
    }
    case "push":
      await pushToUsers([r.to], { title: r.meta.title ?? "SchoolSpec", body: r.body, url: r.meta.url });
      return {};
    default: {
      const file = r.meta.doc && r.schoolId ? await docBuffer(r.schoolId, r.meta.doc) : null;
      const { sent } = await sendEmail(r.to, r.meta.subject ?? "SchoolSpec", r.meta.html ?? r.body, r.meta.fromName,
        file ? [{ filename: r.meta.doc!.name, content: file }] : undefined);
      if (!sent) throw new Error("Resend refused the email");
      return {};
    }
  }
}

/** A send that will never arrive: mark it and give the money back. */
export async function failRow(r: OutboxRow, error: string) {
  await db.update(outbox).set({ status: "failed", error: error.slice(0, 300) }).where(eq(outbox.id, r.id));
  if (r.pricePesewas > 0 && r.schoolId) {
    await db.insert(walletLedger).values({
      id: uid(), schoolId: r.schoolId, kind: "refund", pesewas: r.pricePesewas, reference: `refund_${r.id}`,
      note: r.kind, channel: r.channel, outboxId: r.id,
    }).onConflictDoNothing();
  }
}

/** Send what is due. `ids` limits it to rows just written (the inline send);
 *  without it this is the worker's sweep. Safe to run concurrently: a row is
 *  claimed by flipping queued → sending before anything leaves. */
export async function drainOutbox(opts: { ids?: string[]; limit?: number } = {}) {
  if (opts.ids && !opts.ids.length) return { sent: 0, failed: 0, waiting: 0 };
  const now = new Date();
  const due = and(inArray(outbox.status, ["queued", "sending"]), lte(outbox.nextTryAt, now));
  const picked = await db.select({ id: outbox.id }).from(outbox)
    .where(opts.ids ? and(due, inArray(outbox.id, opts.ids)) : due)
    .orderBy(outbox.nextTryAt).limit(opts.limit ?? 200);
  if (!picked.length) return { sent: 0, failed: 0, waiting: 0 };
  const rows = await db.update(outbox)
    .set({ status: "sending", attempts: sql`${outbox.attempts} + 1`, nextTryAt: minutes(CLAIM_MINUTES) })
    .where(and(due, inArray(outbox.id, picked.map((p) => p.id)))).returning();

  const wait = (r: OutboxRow, until: Date, error?: string) => db.update(outbox)
    .set({ status: "queued", attempts: r.attempts - 1, nextTryAt: until, ...(error ? { error } : {}) }).where(eq(outbox.id, r.id));
  // is the mNotify account out of credit? asked once per sweep, only when an SMS fails
  let creditLeft: Promise<number | null> | null = null;
  const providerEmpty = async (parts: number) => {
    creditLeft ??= mnotifyBalance().then((b) => b == null ? null : Number(b)).catch(() => null);
    const left = await creditLeft;
    return left != null && Number.isFinite(left) && left < parts;
  };

  let sent = 0, failed = 0, waiting = 0, starved = 0;
  const one = async (r: OutboxRow) => {
    if (r.channel === "whatsapp") { failed++; return failRow(r, "WhatsApp is no longer a channel"); }
    // a test school's messages never reach a stranger, whichever door wrote them
    const limit = r.schoolId && r.channel !== "push" ? await outsideLimit(r.schoolId) : null;
    if (limit && (limit.silent || (r.channel !== "telegram" && !limit.allow.has(normContact(r.to))))) {
      failed++; return failRow(r, "Test school: not sent outside the app");
    }
    // no key yet (only rows written before the key was removed): wait, then go
    if (!configured(r)) { waiting++; return wait(r, minutes(60)); }
    try {
      const { providerId } = await deliver(r);
      await db.update(outbox).set({ status: "sent", providerId: providerId ?? null, sentAt: new Date(), error: null })
        .where(eq(outbox.id, r.id));
      sent++;
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      // SchoolSpec's mNotify account is empty: not the school's fault, not a failure — wait for the top-up
      if (r.channel === "sms" && await providerEmpty(r.parts)) {
        waiting++; starved++;
        return wait(r, minutes(15), WAITING_FOR_CREDIT);
      }
      if (r.attempts >= MAX_ATTEMPTS) { failed++; return failRow(r, error); }
      waiting++;
      await db.update(outbox)
        .set({ status: "queued", nextTryAt: minutes(BACKOFF_MINUTES[r.attempts - 1] ?? 15), error: error.slice(0, 300) })
        .where(eq(outbox.id, r.id));
    }
  };
  for (let i = 0; i < rows.length; i += 8) await Promise.all(rows.slice(i, i + 8).map(one));
  if (starved) await alertProviderEmpty(starved);
  return { sent, failed, waiting };
}

/** SMS are piling up because the mNotify account is empty: ring the operator,
 *  at most once an hour (shares the low-credit alert's clock). */
async function alertProviderEmpty(n: number) {
  const s = await getSettings();
  if (s.sms_alert_at && Date.now() - +new Date(s.sms_alert_at) < 3600000) return;
  await setSetting("sms_alert_at", new Date().toISOString());
  await opsAlert(`mNotify is out of SMS credit. ${n} SMS are waiting and will go as soon as you top up mNotify.`);
}

/** A provider's word on a message it accepted earlier. */
export async function providerStatus(providerId: string, status: "delivered" | "read" | "failed", error = "") {
  const [r] = await db.select().from(outbox).where(eq(outbox.providerId, providerId));
  if (!r || r.status === "failed") return;
  if (status === "failed") return failRow(r, error || "The provider could not deliver it");
  if (r.status === "read") return; // read never goes back to delivered
  await db.update(outbox).set({ status }).where(eq(outbox.id, r.id));
}

/** Tell the operator, on the ops bot. Never throws; silent until the bot is
 *  set up and you have sent it /start. */
export async function opsAlert(text: string) {
  try {
    if (!telegramConfigured("ops")) return;
    const { ops_chat_id } = await getSettings();
    if (ops_chat_id) await sendTelegram({ bot: "ops", chatId: ops_chat_id, text });
  } catch { /* an alert must never break what it reports on */ }
}

/** Rings once an hour at most when more than 5% of a channel's sends failed. */
export async function checkFailureRate() {
  const since = minutes(-60);
  const rows = await db.select({ channel: outbox.channel, status: outbox.status, n: sql<number>`count(*)` })
    .from(outbox).where(gte(outbox.createdAt, since)).groupBy(outbox.channel, outbox.status);
  const by = new Map<string, { all: number; failed: number }>();
  for (const r of rows) {
    const e = by.get(r.channel) ?? { all: 0, failed: 0 };
    e.all += Number(r.n); if (r.status === "failed") e.failed += Number(r.n);
    by.set(r.channel, e);
  }
  const bad = [...by].filter(([, e]) => e.all >= 20 && e.failed / e.all > 0.05);
  if (!bad.length) return;
  const last = (await getSettings()).failrate_alert_at;
  if (last && +new Date(last) > +since) return;
  await setSetting("failrate_alert_at", new Date().toISOString());
  await opsAlert(`Sends are failing: ${bad.map(([c, e]) => `${c} ${e.failed} of ${e.all}`).join(", ")} in the last hour.`);
}
