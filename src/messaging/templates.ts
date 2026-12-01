/** The template table, in code (docs/MESSAGING_BUILD_PLAN.md §1). One fixed
 *  sentence per kind; `{{var}}` slots. The SMS wording is EXACTLY what each
 *  call site sent before notify() existed — change it here and nowhere else.
 *  `log` is the kind written to the outbox, kept identical to the old call
 *  sites so every page that reads the log keeps working.
 *
 *  SMS text is plain GSM (no em dashes or curly quotes): one such character
 *  halves the letters an SMS holds. Every SMS goes from the shared sender ID,
 *  so the text carries the school's name (notify() adds it when missing).
 *  Pure and client-safe: the send confirm renders with it live. */

export type Template = { sms: string; log: string };

export const TEMPLATES = {
  // ── fixed sentences ──
  absence: { log: "absence", sms: "{{child}} was marked absent today at {{school}}. Contact the office if unexpected." },
  receipt: { log: "receipt", sms: "{{school}}: GHS {{amount}} received for {{child}}. Receipt {{receiptNo}}. Balance GHS {{balance}}. Thank you." },
  bill: { log: "fees", sms: "{{school}}: {{term}} fees are {{amount}}, due {{due}}. Pay at the office{{confirm}}." },
  reminder: { log: "fees", sms: "{{school}}: fees of GHS {{amount}} are past due. Please settle at the office{{confirm}}." },
  blast: { log: "blast", sms: "{{text}} - {{school}}" },
  staff_nudge_register: { log: "staff-nudge", sms: "Good day {{first}}, the {{class}} register for today hasn't been marked yet. Please mark it in SchoolSpec. - {{school}}" },
  staff_nudge_scores: { log: "staff-nudge", sms: "Good day {{first}}, the {{class}} {{subject}} scores for this term are still missing. Please enter them in SchoolSpec. - {{school}}" },
  parent_login: { log: "login", sms: "{{school}}: your parent login for SchoolSpec is {{login}}, password {{password}}. Please change it after signing in." },
  staff_login: { log: "login", sms: "{{school}}: your SchoolSpec login is {{login}}, password {{password}}. Please change it after signing in." },
  team_login: { log: "staff-login", sms: "{{school}}: your SchoolSpec login is {{login}}, one-time password {{password}}. Sign in and change it under My Account." },
  admission_offer: { log: "admission-offer", sms: "{{text}}" },
  custom: { log: "custom", sms: "{{text}}" },
  // ── free text lives in the app: the ping carries the title and a link ──
  notice_ping: { log: "notice", sms: "{{school}}: new notice - \"{{title}}\". Read it: {{link}}" },
  announcement_ping: { log: "announcement", sms: "{{school}}: announcement - \"{{title}}\". Read it: {{link}}" },
  invoice_ready: { log: "invoice", sms: "{{school}}: {{child}}'s bill for {{term}} is GHS {{amount}}{{due}}. The invoice is in your email and on Telegram. {{link}}" },
  results_ready: { log: "results", sms: "{{school}}: {{child}}'s {{term}} results are ready. See them: {{link}}" },
  report_card_ready: { log: "report", sms: "{{school}}: {{child}}'s report card for {{term}} is ready. See it: {{link}}" },
  homework_set: { log: "homework", sms: "{{school}}: new homework for {{class}} - {{title}}, due {{due}}." },
  emergency_illness: { log: "emergency", sms: "{{school}}: {{child}} is unwell at school. Please call {{phone}} now. Details: {{detail}}" },
  emergency_injury: { log: "emergency", sms: "{{school}}: {{child}} has had an accident at school and is being looked after. Please call {{phone}}. Details: {{detail}}" },
  emergency_medical: { log: "emergency", sms: "{{school}}: {{child}} needs medical attention. Please call {{phone}} immediately. Details: {{detail}}" },
  emergency_behaviour: { log: "emergency", sms: "{{school}}: the head would like to speak with you about {{child}} today. Please call {{phone}}. Details: {{detail}}" },
  emergency_come: { log: "emergency", sms: "{{school}}: please come to the school about {{child}} as soon as you can. Details: {{detail}}" },
  // ── the cycle of use: to the admins and their team only (docs/11) ──
  term_opened: { log: "term", sms: "{{school}}: {{term}} ({{year}}) is open. Registers, scores and fees record into it until {{ends}}." },
  term_closed: { log: "term", sms: "{{school}}: {{term}} ({{year}}) is closed and in Archives. {{reports}} report cards were sent. Fees still owed can still be paid." },
  term_reopened: { log: "term", sms: "{{school}}: {{who}} reopened {{term}} ({{year}}) for a correction. Close it again when the change is done." },
  term_close_due: { log: "term", sms: "{{school}}: {{term}} ended three weeks ago and is still open. Close it from Home so it goes to Archives." },
  retention_warning: { log: "term", sms: "{{school}}: your SchoolSpec records are kept until {{date}} ({{days}} days). Renew to keep them, or download everything from Billing." },
  emergency_pickup: { log: "emergency", sms: "{{school}}: please collect {{child}} early today at {{time}}. Details: {{detail}}" },
} as const satisfies Record<string, Template>;

export type MessageKind = keyof typeof TEMPLATES;

/** Emergencies and absence may overdraw the wallet (MESSAGING_SETUP.md §0). */
export const isEmergency = (kind: MessageKind) => kind.startsWith("emergency_");
export const urgentByDefault = (kind: MessageKind) => kind === "absence" || isEmergency(kind);

/** The six emergency buttons, in the order they are shown. */
export const EMERGENCIES = [
  ["emergency_illness", "Unwell"], ["emergency_injury", "Accident"], ["emergency_medical", "Needs medical attention"],
  ["emergency_behaviour", "Head wants to talk"], ["emergency_come", "Come to the school"], ["emergency_pickup", "Collect early"],
] as const satisfies readonly (readonly [MessageKind, string])[];

/** SchoolSpec to schools: the SMS to the head, by name → its text (SchoolSpec
 *  pays). `first` is the head's first name, `name` the school's. */
export const PLATFORM_TEMPLATES = {
  trial_3_days: "Hello {{first}}, {{name}}'s free trial on SchoolSpec ends in 3 days. Choose a plan here: {{link}}. Nothing is deleted either way.",
  trial_ended: "Hello {{first}}, {{name}}'s trial has ended. Your data is safe. Choose a plan any time: {{link}}",
  payment_failed: "Hello {{first}}, the payment for {{name}}'s SchoolSpec plan did not go through. Try again here: {{link}}. The school stays open for 14 days.",
  suspended: "Hello {{first}}, {{name}}'s SchoolSpec account is paused today because the plan is unpaid. Pay here and it reopens at once: {{link}}",
  renewal_tomorrow: "Hello {{first}}, {{name}}'s SchoolSpec plan renews tomorrow: GHS {{amount}}.",
  wallet_low: "Hello {{first}}, {{name}}'s messaging balance is GHS {{amount}}. Top up here: {{link}}",
  wallet_empty: "Hello {{first}}, {{name}}'s messaging balance is empty, so paid pings have stopped. Notices still reach the app and Telegram. Top up: {{link}}",
  setup_day2: "Hello {{first}}, shall I come and set {{name}} up with you this week? One hour. Reply here or call {{ops}}.",
  setup_day5: "Hello {{first}}, has a teacher at {{name}} marked a register yet? If anything is in the way, call {{ops}}.",
  deletion_10_days: "Hello {{first}}, {{name}}'s data on SchoolSpec will be deleted in 10 days unless you ask us to keep it. Reply here or call {{ops}}.",
  incident: "SchoolSpec: {{text}}. We will update you here.",
} as const;
export type PlatformTemplate = keyof typeof PLATFORM_TEMPLATES;
