import { db } from "@/db";
import { messagingSettings } from "@/db/schema";

/** Console → Messaging settings (docs/MESSAGING_BUILD_PLAN.md §5). Defaults
 *  are the decisions in docs/MESSAGING_SETUP.md §0; a row in
 *  `messaging_settings` overrides one. Money is in pesewas. */
export const SETTING_DEFAULTS = {
  overdraft_pesewas: "2000",        // urgent and absence may go this far below zero
  starting_credit_pesewas: "0",     // new schools start at zero; top up to send SMS
  revenue_target_pesewas: "0",      // the monthly line on the financials trend; 0 = none
  money_live_since: "",             // when real money started (Console → Settings → Go live); before it, all money is test
  paystack_fee_bps: "195",          // Paystack's fee in Ghana, 1.95%, added on top of a top-up
  sms_alert_spare: "1000",          // alert when mNotify credit minus what schools prepaid drops below this many SMS
  ops_phone: process.env.OPS_PHONE ?? "",
  ops_chat_id: "",                  // captured when you send /start to the ops bot
  failrate_alert_at: "",            // last provider-failure alert, so it rings once an hour
  sms_balance: "",                  // mNotify credit at the last check
  sms_balance_at: "",               // when it was checked (hourly)
  sms_alert_at: "",                 // last low-credit alert, so it rings every six hours at most
} as const;
export type SettingKey = keyof typeof SETTING_DEFAULTS;

/** The ones the console form edits, with their labels. */
export const EDITABLE_SETTINGS: [SettingKey, string][] = [
  ["overdraft_pesewas", "Overdraft limit (pesewas)"],
  ["starting_credit_pesewas", "Starting credit for new schools (pesewas)"],
  ["revenue_target_pesewas", "Monthly revenue target (pesewas)"],
  ["paystack_fee_bps", "Paystack fee added to top-ups (basis points, 195 = 1.95%)"],
  ["sms_alert_spare", "Alert when spare mNotify credit falls below (SMS)"],
  ["ops_phone", "Ops phone number (shown in platform messages, gets credit alerts)"],
];

export async function getSettings(): Promise<Record<SettingKey, string>> {
  const out: Record<string, string> = { ...SETTING_DEFAULTS };
  for (const r of await db.select().from(messagingSettings)) if (r.key in out) out[r.key] = r.value;
  return out as Record<SettingKey, string>;
}

export async function setSetting(key: SettingKey, value: string) {
  await db.insert(messagingSettings).values({ key, value })
    .onConflictDoUpdate({ target: messagingSettings.key, set: { value } });
}
