"use client";
import { useState } from "react";
import { Field, inputCls } from "@/ui/kit";
import { SheetFoot } from "@/ui/sheet";
import { linkUrl, render, titleOf } from "@/messaging/render";
import type { ParentReach } from "@/messaging/messages";
import { isGsm, plainSms } from "@/messaging/sms-parts";
import { smsSegments, withSignature } from "./sms";

const ghs = (p: number) => `GHS ${(p / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const BUNDLES = [20, 50, 100, 200];

/** "Message every parent": the box, a live count underneath — letters, SMS
 *  each, who goes free and who by SMS, the exact cost and the balance after —
 *  and a confirm that repeats the numbers before money leaves. Short of
 *  balance, the button becomes "Send and top up": everyone on Telegram or the
 *  app gets it now, the SMS wait, and paying sends them by themselves. */
export function BlastForm({ action, schoolName, reach, emails, initial = "" }: {
  /** a message already written, to check and send */ initial?: string;
  action: (f: FormData) => void | Promise<void>; schoolName: string; reach: ParentReach; emails: number;
}) {
  const [body, setBody] = useState(initial);
  const [viaSms, setViaSms] = useState(true);
  const [viaEmail, setViaEmail] = useState(false);
  // the same two texts notify() sends: the ping with a link, and the whole text for phone-only parents
  const ping = plainSms(render("announcement_ping", { school: schoolName, title: titleOf(body), link: linkUrl("x".repeat(12)) }));
  const full = plainSms(withSignature(body, schoolName));
  const pingParts = smsSegments(ping), fullParts = smsSegments(full);
  const smsPeople = reach.smsPing + reach.smsFull;
  const smsCount = reach.smsPing * pingParts + reach.smsFull * fullParts;
  const people = smsPeople + reach.free;
  const cost = smsCount * reach.smsPrice;
  const enough = reach.balance >= cost;
  const short = Math.max(0, cost - reach.balance);
  const bundle = BUNDLES.find((b) => b * 100 >= short) ?? Math.ceil(short / 100);
  const plain = isGsm(plainSms(body));
  const topUp = viaSms && reach.smsOn && !enough;

  const title = viaSms ? `Send to ${people} parents?` : `Email ${emails} parents?`;
  const detail = [
    viaSms && (reach.smsOn
      ? `${reach.free} free in the app or on Telegram, ${smsPeople} by SMS (${smsCount} SMS). Cost ${ghs(cost)}.`
      : `${reach.free} get it in the app or on Telegram. SMS is not switched on yet, so ${smsPeople} parents without them are not reached.`),
    topUp && `Your balance is ${ghs(reach.balance)}: the free ones go now, the SMS wait, and they send by themselves as soon as you pay GHS ${bundle} (plus Paystack's fee) on the next screen.`,
    viaSms && reach.smsOn && enough && `Balance after ${ghs(reach.balance - cost)}.`,
    viaSms && reach.smsFull > 0 && `${reach.smsFull} parents without a smartphone get the whole text by SMS; the others get its first line and a link.`,
    viaEmail && `${emails} parents have an email.`,
    "There is no un-send.",
  ].filter(Boolean).join(" ");

  return (
    <form action={action} className="flex flex-1 flex-col"><div className="flex-1 space-y-3 pb-5">
      <Field label="Message">
        <textarea name="body" rows={6} maxLength={1000} required className={inputCls}
          value={body} onChange={(e) => setBody(e.target.value)} />
      </Field>
      <div className="flex justify-between text-[13px] text-muted-foreground" data-nums="">
        <span>{body.length} letters · the link SMS is {pingParts} SMS, the whole text {fullParts}</span>
        <span>{reach.smsPrice}p an SMS</span>
      </div>
      {!plain && (
        <p className="rounded-md bg-warning-soft px-3 py-2 text-[13.5px] text-warning">
          An emoji makes each SMS hold only 70 letters, so it costs more. Take it out to keep it cheap.
        </p>
      )}
      {viaSms && (
        <div className="rounded-lg border border-border p-3 text-[14px]">
          <div className="flex h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className="h-full bg-success" style={{ width: `${people ? (reach.free / people) * 100 : 0}%` }} />
            <div className="h-full bg-primary" style={{ width: `${people ? (smsPeople / people) * 100 : 0}%` }} />
          </div>
          <div className="mt-2 flex justify-between"><span>App or Telegram</span><span data-nums="">{reach.free} · free</span></div>
          <div className="flex justify-between">
            <span>SMS</span>
            <span data-nums="">{reach.smsOn ? `${smsPeople} parents · ${smsCount} SMS` : "not switched on yet"}</span>
          </div>
          {reach.smsOn && (
            <>
              <div className="mt-1.5 flex justify-between border-t border-border pt-1.5 font-semibold"><span>Cost</span><span data-nums="">{ghs(cost)}</span></div>
              <div className={enough ? "flex justify-between text-muted-foreground" : "flex justify-between text-danger"}>
                <span>Balance after</span>
                <span data-nums="">{enough ? ghs(reach.balance - cost) : `${ghs(short)} short`}</span>
              </div>
            </>
          )}
        </div>
      )}
      <div className="flex gap-4 text-[15px]">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" name="viaSms" checked={viaSms} onChange={(e) => setViaSms(e.target.checked)} /> App, Telegram &amp; SMS
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" name="viaEmail" checked={viaEmail} onChange={(e) => setViaEmail(e.target.checked)} /> Email
        </label>
      </div>
      {topUp && <input type="hidden" name="topupGhs" value={bundle} />}
      </div>
      <SheetFoot confirm={{ title, body: detail, label: topUp ? `Send and top up GHS ${bundle}` : "Send" }} pending="Sending…" disabled={!body.trim() || (!viaSms && !viaEmail)}
        save={topUp ? `Send and top up GHS ${bundle}` : viaSms && reach.smsOn ? `Send · ${ghs(cost)}` : "Send"} />
    </form>
  );
}
