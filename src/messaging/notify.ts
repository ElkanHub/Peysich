import { and, asc, eq, gte, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  contactChannels, guardians, outbox, pushSubscriptions, staff, walletLedger, type OutboxMeta,
} from "@/db/schema";
import { pushEnabled } from "@/lib/push";
import { uid } from "@/lib/utils";
import { drainOutbox, opsAlert } from "./outbox";
import { mnotifyConfigured } from "./providers/mnotify";
import { telegramConfigured } from "./providers/telegram";
import { render, type Vars } from "./render";
import { getSettings } from "./settings";
import { smsParts } from "./sms-parts";
import { normContact, outsideLimit } from "@/core/clock";
import { TEMPLATES, urgentByDefault, type MessageKind } from "./templates";
import { getBalance, getPrices, ghs, type Channel } from "./wallet";

/** The one door (docs/MESSAGING_BUILD_PLAN.md §1). Nothing else in the app
 *  sends a message. In order: render the kind's fixed sentence, load how the
 *  person can be reached, route (the app, Telegram and email free; then one
 *  SMS by mNotify when there is a phone), price the SMS against the wallet,
 *  write one outbox row per channel, and say what it did so the toast can.
 *  Every SMS goes from the one sender ID (MNOTIFY_SENDER_ID, "SchoolSpec") and
 *  carries the school's name in its text. */

/** `branding` rides along on school rows; nothing here reads it any more
 *  (one shared sender ID for every school). */
export type NotifySchool = { id: string; name: string; branding?: unknown };
export type NotifyTo =
  | { kind: "guardian"; id: string }
  | { kind: "staff"; id: string }
  | { kind: "phone"; phone: string; email?: string }; // a bare contact (an applicant's family): SMS, and email if given

export type NotifyOpts = {
  school: NotifySchool;
  to: NotifyTo;
  kind: MessageKind;
  vars?: Vars;
  link?: string;      // the one-tap link, rendered into {{link}}
  url?: string;       // where the app notification opens
  urgent?: boolean;   // may overdraw the wallet (emergencies and absence already do)
  fullText?: string;  // a phone-only parent gets this by SMS instead of the ping with a link
  messageId?: string; // the `messages` row this ping is for
  freeOnly?: boolean; // the app, Telegram and email only: never costs the school
  logKind?: string;   // override the outbox kind (the sendSms shim uses it)
  /** A paper that goes with it: the PDF is attached on email and sent on Telegram.
   *  The SMS carries the kind's sentence, the ping that says it arrived. */
  doc?: { kind: "invoice" | "receipt"; id: string; name: string };
  /** The email, when the person has an address: without it, email stays quiet. */
  email?: { subject: string; html: string };
};

export type NotifyResult = {
  sent: number;   // people a paid ping went to (queued counts: it is charged and on its way)
  held: number;   // people whose paid ping was held: wallet empty
  failed: number;
  free: number;   // people reached by the app or Telegram only
  testStopped: number; // SMS a test school did not send (core/clock.ts outsideLimit)
  channels: Record<Channel, number>;
  costPesewas: number;
  /** the paid ping's state after the inline send, for callers that say "sent by SMS" */
  status: "sent" | "queued" | "failed" | "held" | "skipped";
};

/** How one person can be reached. */
export type Recipient = {
  phone: string | null; email: string | null; userId: string | null; phoneOnly: boolean;
  telegram: string | null; hasPush: boolean;
};
/** `sms` is false until mNotify is set up: no SMS is written or charged then. */
export type RouteEnv = { sms: boolean; telegram: boolean; smsPrice: number;
  /** a test school: only these phones and addresses may be written to outside the app */
  limit?: { allow: Set<string>; silent: boolean } | null };

/** The shared sender says "SchoolSpec", so the text must say which school. */
export const withSchoolName = (text: string, school: string) =>
  !school || text.toLowerCase().includes(school.toLowerCase()) ? text : `${school}: ${text}`;
export type Planned = {
  channel: Channel; to: string; body: string; parts: number; price: number; meta: OutboxMeta;
};

/** The routing rule, pure: which channels this person gets this message on,
 *  with the text and the price of each. */
export function route(o: Pick<NotifyOpts, "school" | "kind" | "vars" | "link" | "url" | "fullText" | "doc" | "email" | "freeOnly">,
  r: Recipient, env: RouteEnv): Planned[] {
  const vars = { school: o.school.name, link: o.link, ...o.vars };
  // no smartphone: the whole text by SMS, no link to tap
  const full = !!o.fullText && r.phoneOnly;
  const text = full ? render("blast", { text: o.fullText, school: o.school.name }) : render(o.kind, vars);
  const out: Planned[] = [];
  const may = (to: string) => !env.limit || (!env.limit.silent && env.limit.allow.has(normContact(to)));
  if (r.userId && r.hasPush)
    out.push({ channel: "push", to: r.userId, body: text.slice(0, 140), parts: 1, price: 0, meta: { title: o.school.name, url: o.url ?? "/" } });
  // Telegram is the default for everything, papers included — free
  if (r.telegram && env.telegram)
    out.push({ channel: "telegram", to: r.telegram, body: text, parts: 1, price: 0, meta: o.doc ? { doc: o.doc } : {} });
  // email carries the papers and anything written for it — free
  if (r.email && (o.email || o.doc) && may(r.email))
    out.push({ channel: "email", to: r.email, body: text, parts: 1, price: 0,
      meta: { subject: o.email?.subject ?? `${o.school.name}: ${o.doc?.name ?? "message"}`,
        html: o.email?.html ?? `<p style="font-family:system-ui,sans-serif;font-size:15px">${text}</p>`,
        fromName: o.school.name, ...(o.doc ? { doc: o.doc } : {}) } });
  // the one paid channel: an SMS by mNotify, from the shared sender
  if (r.phone && env.sms && !o.freeOnly && may(r.phone)) {
    const body = withSchoolName(text, o.school.name);
    const parts = smsParts(body);
    out.push({ channel: "sms", to: r.phone, body, parts, price: parts * env.smsPrice, meta: {} });
  }
  return out;
}

export async function routeEnv(schoolId: string): Promise<RouteEnv> {
  const [prices, limit] = await Promise.all([getPrices(), outsideLimit(schoolId)]);
  return { sms: mnotifyConfigured() && !limit?.silent, telegram: telegramConfigured() && !limit?.silent, smsPrice: prices.sms.pricePesewas, limit };
}

const key = (to: NotifyTo) => to.kind === "phone" ? `phone:${to.phone}` : `${to.kind}:${to.id}`;

/** Load every recipient of a batch in four queries, whatever its size. */
export async function loadRecipients(schoolId: string, tos: NotifyTo[]): Promise<Map<string, Recipient>> {
  const ids = (k: "guardian" | "staff") => [...new Set(tos.flatMap((t) => t.kind === k ? [t.id] : []))];
  const gIds = ids("guardian"), sIds = ids("staff");
  const [gs, ss, chans] = await Promise.all([
    gIds.length ? db.select({ id: guardians.id, phone: guardians.phone, email: guardians.email, userId: guardians.userId, pref: guardians.contactPref })
      .from(guardians).where(and(eq(guardians.schoolId, schoolId), inArray(guardians.id, gIds))) : [],
    sIds.length ? db.select({ id: staff.id, phone: staff.phone, email: staff.email, userId: staff.userId })
      .from(staff).where(and(eq(staff.schoolId, schoolId), inArray(staff.id, sIds))) : [],
    gIds.length || sIds.length ? db.select().from(contactChannels)
      .where(and(eq(contactChannels.schoolId, schoolId), inArray(contactChannels.ownerId, [...gIds, ...sIds]))) : [],
  ]);
  const userIds = [...gs, ...ss].flatMap((x) => x.userId ? [x.userId] : []);
  const pushers = new Set(pushEnabled && userIds.length
    ? (await db.selectDistinct({ userId: pushSubscriptions.userId }).from(pushSubscriptions)
        .where(inArray(pushSubscriptions.userId, userIds))).map((p) => p.userId)
    : []);
  const chan = new Map(chans.map((c) => [`${c.ownerKind}:${c.ownerId}`, c]));
  const out = new Map<string, Recipient>();
  const add = (k: string, x: { phone: string | null; email?: string | null; userId: string | null }, phoneOnly: boolean) => {
    const c = chan.get(k);
    out.set(k, {
      phone: x.phone || null, email: x.email || null, userId: x.userId, phoneOnly,
      telegram: c?.telegramChatId ?? null, hasPush: !!x.userId && pushers.has(x.userId),
    });
  };
  for (const g of gs) add(`guardian:${g.id}`, g, g.pref === "phone");
  for (const s of ss) add(`staff:${s.id}`, s, false);
  for (const t of tos) if (t.kind === "phone" && t.phone)
    out.set(key(t), { phone: t.phone, email: t.email ?? null, userId: null, phoneOnly: false, telegram: null, hasPush: false });
  return out;
}

const empty = (status: NotifyResult["status"] = "skipped"): NotifyResult => ({
  sent: 0, held: 0, failed: 0, free: 0, testStopped: 0, costPesewas: 0, status,
  channels: { sms: 0, telegram: 0, push: 0, email: 0 },
});

type Row = Omit<NotifyOpts, "school">;

/** What a batch would do, without doing it: the channel split and the cost
 *  for the confirm box ("27 by SMS, 153 free. Cost GHS 1.35."). */
export async function quoteNotify(school: NotifySchool, rows: Row[]) {
  const [env, people, balance] = await Promise.all([
    routeEnv(school.id), loadRecipients(school.id, rows.map((r) => r.to)), getBalance(school.id),
  ]);
  const q = { sms: 0, free: 0, costPesewas: 0, balance };
  for (const row of rows) {
    const r = people.get(key(row.to));
    const plan = r ? route({ ...row, school }, r, env) : [];
    const paid = plan.filter((p) => p.channel === "sms");
    for (const p of paid) { q.sms++; q.costPesewas += p.price; }
    if (!paid.length && plan.length) q.free++;
  }
  return { ...q, enough: balance >= q.costPesewas, after: balance - q.costPesewas };
}

/** The first rows of a batch go out before the action returns, so a single
 *  alert or a login is on the phone at once; a big batch finishes in the
 *  minute worker. */
const INLINE_SENDS = 25;

/** Many recipients, one wallet context, one summed result. */
export async function notifyMany(school: NotifySchool, rows: Row[]): Promise<NotifyResult> {
  const total = empty();
  if (!rows.length) return total;
  const [env, people, balance0, settings] = await Promise.all([
    routeEnv(school.id), loadRecipients(school.id, rows.map((r) => r.to)), getBalance(school.id), getSettings(),
  ]);
  const overdraft = Number(settings.overdraft_pesewas) || 0;
  const started = new Date();
  let balance = balance0;
  const stopped = (phone: string | null) => !!phone && !!env.limit && (env.limit.silent || !env.limit.allow.has(normContact(phone)));
  const inserts: (typeof outbox.$inferInsert)[] = [];
  const charges: (typeof walletLedger.$inferInsert)[] = [];

  for (const row of rows) {
    const r = people.get(key(row.to));
    if (!r) continue;
    const logKind = row.logKind ?? TEMPLATES[row.kind].log;
    const floor = row.urgent || urgentByDefault(row.kind) ? -overdraft : 0;
    let paid = false, held = false, free = false;
    for (const p of route({ ...row, school }, r, env)) {
      const id = uid();
      const isPaid = p.channel === "sms";
      const hold = isPaid && balance - p.price < floor;
      inserts.push({
        id, schoolId: school.id, messageId: row.messageId, kind: logKind, channel: p.channel, to: p.to, body: p.body,
        meta: p.meta, parts: p.parts, status: hold ? "held" : "queued", pricePesewas: hold ? 0 : p.price,
        nextTryAt: started, // the app's clock, so the inline send below never loses to the database's
      });
      if (hold) { held = true; continue; }
      if (!isPaid) { free = true; total.channels[p.channel]++; continue; }
      paid = true; total.channels[p.channel]++; total.costPesewas += p.price;
      if (p.price > 0) {
        balance -= p.price;
        charges.push({
          id: uid(), schoolId: school.id, kind: "charge", pesewas: -p.price, reference: id, note: logKind,
          pricePesewas: p.price / p.parts, channel: p.channel, outboxId: id,
        });
      }
    }
    if (paid) total.sent++; else if (held) total.held++;
    if (!paid && free) total.free++;
    if (!row.freeOnly && stopped(r.phone)) total.testStopped++;
  }
  if (!inserts.length) return total;
  await db.insert(outbox).values(inserts);
  if (charges.length) await db.insert(walletLedger).values(charges);
  if (balance < 0 && balance0 >= 0) await opsAlert(`${school.name} is using its messaging overdraft: balance ${ghs(balance)}.`);

  const inline = inserts.filter((i) => i.status === "queued").slice(0, INLINE_SENDS).map((i) => i.id);
  const drained = await drainOutbox({ ids: inline });
  total.failed = drained.failed;
  // the state of the paid ping, for single sends that say "sent by SMS"
  const firstPaid = inserts.find((i) => i.channel === "sms");
  if (firstPaid?.status === "held") total.status = "held";
  else if (firstPaid) {
    const [now] = await db.select({ status: outbox.status }).from(outbox).where(eq(outbox.id, firstPaid.id));
    total.status = now?.status === "sent" ? "sent" : now?.status === "failed" ? "failed" : "queued";
  }
  return total;
}

export async function notify(opts: NotifyOpts): Promise<NotifyResult> {
  const { school, ...row } = opts;
  return notifyMany(school, [row]);
}

/** The toast's tail: who was told, how, and what it cost.
 *  "3 parents told (3 SMS · GHS 0.15)." */
export function sentSentence(r: NotifyResult, who = "parents") {
  const out: string[] = [];
  if (r.sent) out.push(`${r.sent} ${who} told (${r.channels.sms} SMS · ${ghs(r.costPesewas)}).`);
  if (r.held) out.push(`${r.held} SMS waiting — not enough messaging balance. They send by themselves after a top-up under Billing.`);
  if (r.free) out.push(`${r.free} reached free — ${[r.channels.push && `${r.channels.push} in the app`, r.channels.telegram && `${r.channels.telegram} on Telegram`, r.channels.email && `${r.channels.email} by email`].filter(Boolean).join(", ")}.`);
  if (r.testStopped) out.push(`${r.testStopped} SMS not sent: this is a test school.`);
  return out.join(" ");
}

/** How long a held SMS is still worth sending once the wallet is topped up.
 *  Older ones stay held: an absence alert from last week is noise. */
const HELD_FRESH_DAYS = 7;

/** After money comes in: charge and send the SMS that were held for an empty
 *  wallet, oldest first, as far as the balance goes (urgent kinds may use the
 *  overdraft, as they could when first sent). */
export async function releaseHeld(schoolId: string): Promise<number> {
  const since = new Date(Date.now() - HELD_FRESH_DAYS * 86400000);
  const held = await db.select().from(outbox)
    .where(and(eq(outbox.schoolId, schoolId), eq(outbox.plane, "school"), eq(outbox.status, "held"),
      eq(outbox.channel, "sms"), gte(outbox.createdAt, since)))
    .orderBy(asc(outbox.createdAt)).limit(2000);
  if (!held.length) return 0;
  const [prices, settings] = await Promise.all([getPrices(), getSettings()]);
  let balance = await getBalance(schoolId);
  const overdraft = Number(settings.overdraft_pesewas) || 0;
  const released: string[] = [];
  for (const r of held) {
    const price = r.parts * prices.sms.pricePesewas;
    const floor = r.kind === "absence" || r.kind === "emergency" ? -overdraft : 0;
    if (balance - price < floor) continue;
    const [won] = await db.update(outbox).set({ status: "queued", pricePesewas: price, nextTryAt: new Date() })
      .where(and(eq(outbox.id, r.id), eq(outbox.status, "held"))).returning({ id: outbox.id });
    if (!won) continue; // someone else released it
    if (price > 0) await db.insert(walletLedger).values({
      id: uid(), schoolId, kind: "charge", pesewas: -price, reference: r.id, note: r.kind,
      pricePesewas: prices.sms.pricePesewas, channel: "sms", outboxId: r.id,
    }).onConflictDoNothing();
    balance -= price;
    released.push(r.id);
  }
  if (released.length) await drainOutbox({ ids: released.slice(0, INLINE_SENDS) }); // the rest go with the minute worker
  return released.length;
}
