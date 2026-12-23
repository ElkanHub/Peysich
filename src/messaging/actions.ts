"use server";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireSchool } from "@/core/school-context";
import { getSession } from "@/core/session";
import { db } from "@/db";
import { schools } from "@/db/schema";
import { withFlash } from "@/lib/flash";
import { initCheckout, onlinePayEnabled } from "@/lib/paystack";
import {
  addManualCredit, CHANNELS, ghs, MIN_TOPUP_PESEWAS, setPrice, topUpReference, withPaystackFee, type Channel,
} from "./wallet";
import { logTimeline } from "./platform";
import { setTelegramWebhook, telegramConfigured } from "./providers/telegram";
import { EDITABLE_SETTINGS, getSettings, setSetting } from "./settings";

/** Bound and posted values can be forged: only ever go back to a page of this app. */
const safePath = (p: unknown) => typeof p === "string" && p.startsWith("/") && !p.startsWith("//") ? p : "/billing";

/** School side: open Paystack for a wallet top-up. The form posts either a
 *  preset button (`amount`) or the typed box (`custom`), in cedis — the
 *  credit. Paystack's fee (Platform Settings, 1.95%) is added on top of the
 *  charge. `back` is where to land after paying (the send screen, say); held
 *  SMS go out by themselves once the money is in. */
export async function startWalletTopUp(slug: string, f: FormData) {
  const { school, user } = await requireSchool(slug, ["admin"]);
  const ghsIn = Number(f.get("amount") || f.get("custom") || 0);
  const pesewas = Math.round(ghsIn * 100);
  const back = safePath(f.get("back"));
  if (!Number.isFinite(pesewas) || pesewas < MIN_TOPUP_PESEWAS)
    redirect(withFlash("/billing", `The smallest top-up is ${ghs(MIN_TOPUP_PESEWAS)}. Nothing was charged.`, { error: true }));
  if (!onlinePayEnabled)
    redirect(withFlash("/billing", "Online payment is not switched on yet, so top-ups are added by SchoolSpec for now. Call us.", { error: true }));
  const reference = topUpReference(pesewas);
  const { charge } = withPaystackFee(pesewas, Number((await getSettings()).paystack_fee_bps));
  const email = (user as { email?: string }).email ?? `${slug}@schoolspec.com`;
  // Paystack's refusal comes back as its own sentence on Billing, never the error screen
  let checkoutUrl: string;
  try {
    ({ checkoutUrl } = await initCheckout({
      email, amountPesewas: charge, reference,
      callbackUrl: `/billing?topup=${reference}${back !== "/billing" ? `&back=${encodeURIComponent(back)}` : ""}`,
      metadata: { kind: "wallet", schoolId: school.id, creditPesewas: String(pesewas) },
    }));
  } catch (e) {
    const { opsAlert } = await import("./outbox");
    await opsAlert(`Top-up could not start for ${school.name}: ${(e as Error).message}`).catch(() => {});
    redirect(withFlash("/billing", `The payment page could not open: ${(e as Error).message}. Nothing was charged — try again, or call us and we add the credit.`, { error: true }));
  }
  redirect(checkoutUrl);
}

async function requirePlatformAdmin() {
  const session = await getSession();
  const u = session?.user as { id: string; role: string; name: string } | undefined;
  if (!u || u.role !== "platform_admin") throw new Error("Forbidden");
  return u;
}

/** Console: the price per channel, in pesewas. */
export async function updatePriceSetting(channel: string, f: FormData) {
  await requirePlatformAdmin();
  if (!CHANNELS.includes(channel as Channel)) throw new Error("Unknown channel");
  const price = Math.max(0, Math.round(Number(f.get("price") ?? 0)));
  const cost = Math.max(0, Math.round(Number(f.get("cost") ?? 0)));
  await setPrice(channel as Channel, price, cost);
  revalidatePath("/platform/settings");
}

/** Console: credit a school by hand (a cash top-up, a goodwill credit). */
export async function addSchoolCredit(schoolId: string, f: FormData) {
  const u = await requirePlatformAdmin();
  const pesewas = Math.round(Number(f.get("amountGhs") ?? 0) * 100);
  if (!(pesewas > 0)) redirect(`/platform/schools/${schoolId}`);
  const note = String(f.get("note") ?? "").trim() || "Manual credit";
  await addManualCredit(schoolId, pesewas, note, u.id);
  await logTimeline(schoolId, "credit", `${ghs(pesewas)} added — ${note}`, u.name);
  revalidatePath(`/platform/schools/${schoolId}`);
  redirect(`/platform/schools/${schoolId}`);
}

/** Console: "Log a call" / "Log a visit". Besides the record, it holds every
 *  automatic message to the school for seven days. */
export async function logContact(schoolId: string, kind: "call" | "visit", f: FormData) {
  const u = await requirePlatformAdmin();
  await logTimeline(schoolId, kind === "visit" ? "visit" : "call", String(f.get("note") ?? "").trim().slice(0, 500), u.name);
  revalidatePath(`/platform/schools/${schoolId}`);
  redirect(withFlash(`/platform/schools/${schoolId}`,
    `${kind === "visit" ? "Visit" : "Call"} logged. Automatic messages to this school are held for 7 days.`));
}

/** Console: pause or resume every automatic message to one school. */
export async function setAutoMessagesPaused(schoolId: string, paused: boolean) {
  const u = await requirePlatformAdmin();
  await db.update(schools).set({ autoMessagesPaused: paused }).where(eq(schools.id, schoolId));
  await logTimeline(schoolId, paused ? "paused" : "resumed", paused ? "Automatic messages paused" : "Automatic messages resumed", u.name);
  revalidatePath(`/platform/schools/${schoolId}`);
  redirect(withFlash(`/platform/schools/${schoolId}`,
    paused ? "Paused. This school gets no automatic messages until you resume." : "Resumed. Automatic messages will go again."));
}

/** Console: mark or unmark a test school. A test school keeps working, but
 *  none of its money, students or messages count in the console's numbers. */
export async function setTestSchool(schoolId: string, on: boolean) {
  const u = await requirePlatformAdmin();
  await db.update(schools).set({ isTest: on }).where(eq(schools.id, schoolId));
  await logTimeline(schoolId, "test", on ? "Marked as a test school" : "No longer a test school", u.name);
  revalidatePath("/platform");
  redirect(withFlash(`/platform/schools/${schoolId}`, on
    ? "Marked as a test school. It is left out of every number in the console."
    : "This school counts again in the console's numbers."));
}

/** Console: real money starts now. From this moment only money recorded from
 *  now on counts, and every real school's SMS balance starts again from
 *  nothing (the test credit before it is gone; test schools keep theirs).
 *  Nothing is deleted: `undo` puts the test money back. */
export async function setMoneyLive(undo: boolean) {
  await requirePlatformAdmin();
  await setSetting("money_live_since", undo ? "" : new Date().toISOString());
  revalidatePath("/platform", "layout");
  redirect(withFlash("/platform/settings", undo
    ? "Back to test mode: every payment counts again, test money included."
    : "Live. From now on only real money counts; real schools' SMS balances start from GHS 0."));
}

/** Console: the messaging settings form. */
export async function saveMessagingSettings(f: FormData) {
  await requirePlatformAdmin();
  for (const [key] of EDITABLE_SETTINGS) await setSetting(key, String(f.get(key) ?? "").trim());
  revalidatePath("/platform/settings");
  redirect(withFlash("/platform/settings", "Messaging settings saved. They apply to the next send."));
}

/** Console: read the mNotify credit now (the minute worker does it hourly). */
export async function checkSmsCreditNow() {
  await requirePlatformAdmin();
  const { watchProvider } = await import("./provider-watch");
  const c = await watchProvider(true);
  revalidatePath("/platform/messaging");
  redirect(withFlash("/platform/messaging", c?.credit != null
    ? `mNotify has ${c.credit.toLocaleString()} SMS. Schools have prepaid ${c.prepaid.toLocaleString()}.`
    : "mNotify did not answer. Check MNOTIFY_API_KEY and MNOTIFY_SENDER_ID in Vercel.", { error: c?.credit == null }));
}

/** Console: one SMS straight through mNotify to a number you type — proves the
 *  key, the approved sender ID and the credit from production. Logged on the
 *  platform plane (no school wallet); mNotify's answer is shown as it came. */
export async function sendTestSms(f: FormData) {
  await requirePlatformAdmin();
  const to = String(f.get("to") ?? "").replace(/[\s-]/g, "");
  if (!/^(\+?233|0)\d{9}$/.test(to)) redirect(withFlash("/platform/messaging", "Type a Ghana number, like 0241234567.", { error: true }));
  const { mnotifyConfigured, sendMnotify } = await import("./providers/mnotify");
  if (!mnotifyConfigured()) redirect(withFlash("/platform/messaging", "SMS is not connected: set MNOTIFY_API_KEY and MNOTIFY_SENDER_ID in Vercel and redeploy.", { error: true }));
  const at = new Date().toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Accra" });
  const body = `SchoolSpec test: SMS from the app is working. Sent ${at}.`;
  const { outbox } = await import("@/db/schema");
  const { uid } = await import("@/lib/utils");
  const { smsParts } = await import("./sms-parts");
  const row = { id: uid(), plane: "platform", kind: "test", channel: "sms", to, body, parts: smsParts(body), pricePesewas: 0 };
  let message: string, error = false;
  try {
    const { providerId } = await sendMnotify({ to, body });
    await db.insert(outbox).values({ ...row, status: "sent", providerId: providerId ?? null, sentAt: new Date(), nextTryAt: new Date() });
    message = `Test SMS accepted by mNotify for ${to} (campaign ${providerId ?? "?"}). It should arrive within a minute.`;
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    await db.insert(outbox).values({ ...row, status: "failed", error: why.slice(0, 300), nextTryAt: new Date() });
    message = `mNotify refused the test SMS: ${why}. Check the API key, that the sender ID matches the approved one exactly, and the credit.`;
    error = true;
  }
  revalidatePath("/platform/messaging");
  redirect(withFlash("/platform/messaging", message, { error, art: error ? "error" : "sent" }));
}

/** Console: point both Telegram bots at this deployment. Done once per domain. */
export async function connectTelegram() {
  await requirePlatformAdmin();
  const h = await headers();
  const origin = `https://${h.get("x-forwarded-host") ?? h.get("host")}`;
  const done: string[] = [];
  try {
    for (const bot of ["school", "ops"] as const)
      if (telegramConfigured(bot)) { await setTelegramWebhook(bot, origin); done.push(bot === "ops" ? "the ops bot" : "the school bot"); }
  } catch (e) {
    redirect(withFlash("/platform/settings", `Telegram said no: ${e instanceof Error ? e.message : e}`, { error: true }));
  }
  redirect(withFlash("/platform/settings", done.length
    ? `Connected ${done.join(" and ")}. Now send /start to the ops bot from your phone.`
    : "No Telegram bot token is set yet (TELEGRAM_BOT_TOKEN, TELEGRAM_OPS_TOKEN).", { error: !done.length }));
}
