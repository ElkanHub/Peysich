import Link from "next/link";
import { getCurrentTerm } from "@/core/school-context";
import { onlinePayEnabled } from "@/lib/paystack";
import { startWalletTopUp } from "@/messaging/actions";
import { getSettings } from "@/messaging/settings";
import {
  ensureStartingCredit, getBalance, getPrices, ghs, heldCount, lastsFor, MIN_TOPUP_PESEWAS, smsFor, smsPace,
  TOPUP_PRESETS_GHS, usageSince, withPaystackFee,
} from "@/messaging/wallet";
import { Sheet } from "@/ui/sheet";
import { Card, StateArt, btnGhostCls, inputCls } from "@/ui/kit";
import { cn } from "@/lib/utils";

const KIND_WORDS: Record<string, string> = {
  absence: "absence alerts", receipt: "receipts", fees: "bills & reminders", blast: "texts to all parents",
  "staff-nudge": "teacher reminders", login: "logins", "staff-login": "logins", "admission-offer": "admission offers",
  custom: "other", notice: "notices", announcement: "announcements", emergency: "emergencies",
  results: "results", report: "report cards", homework: "homework", invoice: "invoices",
};

/** Billing → Messages & SMS: the balance in SMS (cedis under it) and how long
 *  it lasts, one-tap bundles with Paystack's fee shown, the SMS waiting for a
 *  top-up, this term's split between paid SMS and the free channels, and the
 *  door to the full history. SMS is the only paid channel (mNotify, 5p). */
export async function MessagingCard({ slug, schoolId }: { slug: string; schoolId: string }) {
  await ensureStartingCredit(schoolId);
  const term = await getCurrentTerm(schoolId);
  const since = new Date(term?.startsAt ?? "2000-01-01"); // no term yet: everything so far
  const [balance, prices, use, held, pace, settings] = await Promise.all([
    getBalance(schoolId), getPrices(), usageSince(schoolId, since), heldCount(schoolId), smsPace(schoolId), getSettings(),
  ]);
  const price = prices.sms.pricePesewas;
  const sms = smsFor(balance, price);
  const lasts = lastsFor(sms, pace);
  const feeBps = Number(settings.paystack_fee_bps) || 0;
  const low = balance < MIN_TOPUP_PESEWAS || (pace > 0 && sms / pace < 3);
  const fill = Math.min(100, Math.round((balance / 10000) * 100)); // the bar is full at GHS 100
  const free = use.channels.telegram.n + use.channels.push.n + use.channels.email.n;
  const total = use.channels.sms.n + free;

  return (
    <Card className="mb-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0 flex-1">
          <p className="text-[14px] text-muted-foreground">SMS balance</p>
          <p className={cn("mt-1 text-3xl font-semibold tracking-tight", balance <= 0 ? "text-danger" : low ? "text-warning" : "")} data-nums="">
            {sms.toLocaleString()} SMS
          </p>
          <p className="mt-0.5 text-[14px] text-muted-foreground" data-nums="">
            {ghs(balance)}{lasts ? <> · lasts {lasts} at your usual pace</> : null}
          </p>
          <div className="mt-2 h-1.5 max-w-xs overflow-hidden rounded-full bg-muted">
            <div className={cn("h-full rounded-full", balance <= 0 ? "bg-danger" : low ? "bg-warning" : "bg-success")} style={{ width: `${Math.max(fill, balance > 0 ? 3 : 0)}%` }} />
          </div>
        </div>
        <div className="text-[15px] sm:text-right">
          <p><b>{price}p</b> an SMS <span className="text-muted-foreground">(160 letters)</span></p>
          <p className="text-muted-foreground">Telegram, the app and email: free</p>
        </div>
      </div>

      {(held > 0 || balance <= 0) && (
        <div className={cn("mt-4 flex items-center gap-3 rounded-lg p-2 pr-4", balance <= 0 ? "bg-danger-soft" : "bg-warning-soft")}>
          <span className="shrink-0 rounded-md bg-card"><StateArt name={held > 0 ? "waiting" : "balance-low"} width={84} /></span>
          <p className={cn("text-[15px]", balance <= 0 ? "text-danger" : "text-warning")}>
            {held > 0
              ? <><b>{held} SMS {held === 1 ? "is" : "are"} waiting.</b> They send by themselves the moment you top up — nothing is lost.</>
              : <><b>No SMS balance.</b> Parents on Telegram or the app still get every message. Top up so the rest get theirs by SMS.</>}
          </p>
        </div>
      )}
      {held === 0 && balance > 0 && low && (
        <div className="mt-4 flex items-center gap-3 rounded-lg bg-warning-soft p-2 pr-4">
          <span className="shrink-0 rounded-md bg-card"><StateArt name="balance-low" width={84} /></span>
          <p className="text-[15px] text-warning"><b>Running low.</b> Top up so absence alerts and bills keep going out by SMS.</p>
        </div>
      )}

      <div className="mt-5"><Sheet id="topup" hold label="Top up SMS" title="Top up SMS" sub={`You have ${sms.toLocaleString()} SMS now. Credit never expires.`}>
      <form action={startWalletTopUp.bind(null, slug)} className="flex flex-1 flex-col">
        {onlinePayEnabled ? (
          <>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {TOPUP_PRESETS_GHS.map((a) => {
                const { charge } = withPaystackFee(a * 100, feeBps);
                return (
                  <button key={a} name="amount" value={a}
                    className="flex flex-col items-start rounded-lg border border-border-strong bg-card px-3 py-2.5 text-left hover:border-primary hover:bg-primary/5">
                    <span className="text-[17px] font-semibold" data-nums="">{smsFor(a * 100, price).toLocaleString()} SMS</span>
                    <span className="text-[13px] text-muted-foreground" data-nums="">Pay {ghs(charge)}</span>
                  </button>
                );
              })}
            </div>
            <div className="mt-2 flex gap-2">
              <input name="custom" type="number" min={MIN_TOPUP_PESEWAS / 100} step="1" inputMode="numeric"
                placeholder="Or another amount, GHS" className={cn(inputCls, "h-12 text-[16px]")} />
              <button className={cn(btnGhostCls, "h-12 shrink-0 px-5 text-[16px]")}>Top up</button>
            </div>
            <p className="mt-2 text-[13px] text-muted-foreground">
              GHS 20 buys {smsFor(2000, price).toLocaleString()} SMS. Paystack&apos;s {(feeBps / 100).toFixed(2)}% fee is added at checkout.
              Pay by MoMo or card on the next screen.
            </p>
          </>
        ) : (
          <p className="mt-1 text-[15px] text-muted-foreground">
            Online payment is not switched on yet. Call SchoolSpec and the credit is added for you.
          </p>
        )}
      </form>
      </Sheet></div>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <div>
          <p className="font-semibold">This term</p>
          {total > 0 && (
            <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
              <div className="h-full bg-primary" style={{ width: `${(use.channels.sms.n / total) * 100}%` }} />
              <div className="h-full bg-success" style={{ width: `${(free / total) * 100}%` }} />
            </div>
          )}
          <ul className="mt-2 space-y-1 text-[15px]">
            <li className="flex justify-between"><span>SMS</span><span data-nums="">{use.channels.sms.n.toLocaleString()} · {ghs(use.channels.sms.pesewas)}</span></li>
            <li className="flex justify-between"><span>Telegram</span><span data-nums="">{use.channels.telegram.n.toLocaleString()} · free</span></li>
            <li className="flex justify-between"><span>App</span><span data-nums="">{use.channels.push.n.toLocaleString()} · free</span></li>
            <li className="flex justify-between"><span>Email</span><span data-nums="">{use.channels.email.n.toLocaleString()} · free</span></li>
          </ul>
          <p className="mt-2 text-[13px] text-muted-foreground">Every parent who links Telegram or installs the app costs nothing to reach.</p>
        </div>
        <div>
          <p className="font-semibold">By kind</p>
          <p className="mt-1 text-[15px] text-muted-foreground">
            {use.byKind.length
              ? use.byKind.map(([k, n]) => `${KIND_WORDS[k] ?? k} ${n}`).join(" · ")
              : "Nothing sent by SMS yet this term."}
          </p>
          <p className="mt-3 text-[13px] text-muted-foreground">
            Every SMS comes from <b>SchoolSpec</b> and starts with the school&apos;s name, so parents know who wrote.
          </p>
        </div>
      </div>
      <Link href="/billing/messages" className="mt-4 inline-block text-[15px] font-medium text-primary underline-offset-2 hover:underline">
        Every message and top-up →
      </Link>
    </Card>
  );
}
