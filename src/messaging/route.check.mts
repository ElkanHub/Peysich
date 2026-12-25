/** Routing and pricing check for the one door — run: pnpm run check:messaging
 *  Pure functions only: nothing is sent and the database is never touched. */
import assert from "node:assert/strict";

process.env.DATABASE_URL ??= "postgres://check:check@localhost:5432/check"; // never connected to
const { route, withSchoolName } = await import("./notify");
const { titleOf } = await import("./render");
const { smsParts } = await import("./sms-parts");
const { readLinkPayload, linkPayload } = await import("./providers/telegram");
const { withPaystackFee, smsFor } = await import("./wallet");

const school = { id: "s1", name: "St. Mary's" };
const env = { sms: true, telegram: true, smsPrice: 5 };
const none = { phone: null, email: null, userId: null, phoneOnly: false, telegram: null, hasPush: false };
const channels = (p: { channel: string }[]) => p.map((x) => x.channel).join(",");

// no template may carry a character outside the SMS alphabet: it would halve the letters an SMS
const { TEMPLATES } = await import("./templates");
const { isGsm } = await import("./sms-parts");
for (const [k, v] of Object.entries(TEMPLATES)) assert.ok(isGsm(v.sms.replace(/\{\{\w+\}\}/g, "")), `template ${k} is not plain SMS text`);

// SMS arithmetic: 160 in one part, 153 after; one non-GSM character makes it 70/67
assert.equal(smsParts("a".repeat(160)), 1);
assert.equal(smsParts("a".repeat(161)), 2);
assert.equal(smsParts("a".repeat(70) + "—"), 2);
{ // what a phone keyboard types, and the fee reminder with a number to confirm: still one SMS
  const { plainSms } = await import("./sms-parts"), { reminderBody, confirmTail } = await import("@/modules/fees/config");
  assert.equal(plainSms("“It’s today” — come…"), '"It\'s today" - come...');
  const cfg = { confirmPhone: "0244123456" } as Parameters<typeof confirmTail>[0];
  assert.equal(smsParts(reminderBody("St. Mary's Basic School", cfg, 40000)), 1);
}

// a bare phone: one SMS at 5p a part, from the shared sender (no per-school sender in meta)
const absence = { school, kind: "absence" as const, vars: { child: "Ama", office: "0302000000" } };
let p = route(absence, { ...none, phone: "0241234567" }, env);
assert.equal(channels(p), "sms");
assert.equal(p[0].price, 5);
assert.deepEqual(p[0].meta, {});
assert.ok(p[0].body.includes("St. Mary's"));

// a test school writes only to its own test contacts, and to nobody on a test date
const limit = { allow: new Set(["0593371288"]), silent: false };
assert.equal(route(absence, { ...none, phone: "0241234567" }, { ...env, limit }).length, 0);
assert.equal(channels(route(absence, { ...none, phone: "+233 59 337 1288" }, { ...env, limit })), "sms");
assert.equal(route(absence, { ...none, phone: "0593371288" }, { ...env, limit: { ...limit, silent: true } }).length, 0);
// a reminder from the term plan never costs the school
assert.equal(channels(route({ ...absence, freeOnly: true }, { ...none, phone: "0241234567", telegram: "99" }, env)), "telegram");

// the shared sender says SchoolSpec, so the text names the school — added when it doesn't already
assert.equal(withSchoolName("Fees are due Friday.", "St. Mary's"), "St. Mary's: Fees are due Friday.");
assert.equal(withSchoolName("St. Mary's: fees are due.", "St. Mary's"), "St. Mary's: fees are due.");
p = route({ school, kind: "custom", vars: { text: "Bring a cutlass on Monday." } }, { ...none, phone: "024" }, env);
assert.equal(p[0].body, "St. Mary's: Bring a cutlass on Monday.");

// mNotify not set up: no SMS is written, so nobody is charged — the free channels still go
assert.equal(channels(route(absence, { ...none, phone: "024", telegram: "99" }, { ...env, sms: false })), "telegram");
assert.equal(route(absence, { ...none, phone: "024" }, { ...env, sms: false }).length, 0);

// the app and Telegram always, free, before the SMS
p = route(absence, { phone: "024", email: null, userId: "u1", hasPush: true, telegram: "99", phoneOnly: false }, env);
assert.equal(channels(p), "push,telegram,sms");
assert.equal(p[0].price + p[1].price, 0);

// emergencies: one SMS (and the free channels), nothing doubled
p = route({ school, kind: "emergency_illness", vars: { child: "Ama", phone: "0302", detail: "Fever" } }, { ...none, phone: "024" }, env);
assert.equal(channels(p), "sms");

// a phone-only parent gets the whole text by SMS, never the ping with a link
const ping = { school, kind: "announcement_ping" as const, vars: { title: "Closing early" }, link: "https://x/n/abc", fullText: "We close at 1pm on Friday." };
p = route(ping, { ...none, phone: "024", phoneOnly: true }, env);
assert.equal(channels(p), "sms");
assert.equal(p[0].body, "We close at 1pm on Friday. - St. Mary's");
assert.ok(route(ping, { ...none, phone: "024" }, env)[0].body.includes("https://x/n/abc"));
// a long first line is cut with plain dots: the link SMS stays one SMS
const long = "PTA meeting this Saturday 9am in the main hall. Please come with your ward's report card. Thank you.";
p = route({ ...ping, vars: { title: titleOf(long) }, link: "https://schoolspec.com/n/abcdefghijkl" }, { ...none, phone: "024" }, env);
assert.equal(p[0].parts, 1, p[0].body);
assert.equal(titleOf("First line\nsecond"), "First line");

// Paystack's fee on top (1.95%): GHS 20 credit charges GHS 20.41, and the fee covers what Paystack keeps
const f = withPaystackFee(2000, 195);
assert.equal(f.charge, 2041);
assert.ok(f.charge - Math.ceil(f.charge * 0.0195) >= 2000);
assert.equal(withPaystackFee(2000, 0).charge, 2000);
// what a balance buys at 5p
assert.equal(smsFor(2000, 5), 400);
assert.equal(smsFor(-100, 5), 0);

// the Telegram link payload: signed, round-trips, and a forged one is refused
const id = "0199a1b2-c3d4-7e5f-8a6b-0123456789ab";
const payload = linkPayload("guardian", id);
assert.ok(/^[A-Za-z0-9_-]{1,64}$/.test(payload));
assert.deepEqual(readLinkPayload(payload), { kind: "guardian", idNoDashes: id.replace(/-/g, "") });
assert.equal(readLinkPayload(payload.replace(/^g/, "s")), null);

// a paper: Telegram carries the PDF, email gets it attached, the phone gets the ping — email stays quiet without a paper or an email body
const paper = { school, kind: "invoice_ready" as const, vars: { child: "Ama", term: "Term 1", amount: "500.00", due: "" },
  doc: { kind: "invoice" as const, id: "inv1", name: "INV-1.pdf" } };
const family = { ...none, phone: "024", email: "p@x.com", telegram: "99" };
p = route(paper, family, env);
assert.equal(channels(p), "telegram,email,sms");
assert.deepEqual(p[0].meta.doc, paper.doc);
assert.deepEqual(p[1].meta.doc, paper.doc);
assert.equal(p[1].price + p[0].price, 0);
assert.equal(channels(route(absence, family, env)), "telegram,sms");
assert.equal(channels(route({ ...absence, email: { subject: "s", html: "<p>h</p>" } }, family, env)), "telegram,email,sms");

console.log("messaging: ok (SMS-only routing, school name, 5p, Paystack fee, SMS parts, Telegram link, papers)");
process.exit(0);
