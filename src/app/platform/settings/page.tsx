import { requireConsole } from "@/core/console";
import { db } from "@/db";
import { plans } from "@/db/schema";
import { updatePlan } from "../actions";
import { Badge, Card, DataTable, PageHeader, Tr, Td, btnCls, btnGhostCls } from "@/ui/kit";
import { ConfirmButton } from "@/ui/confirm";
import { paystackMode } from "@/lib/paystack";
import { moneyScope } from "@/core/money-scope";
import { connectTelegram, saveMessagingSettings, setMoneyLive, updatePriceSetting } from "@/messaging/actions";
import { EDITABLE_SETTINGS, getSettings } from "@/messaging/settings";
import { CHANNELS, getPrices } from "@/messaging/wallet";

const STANDARD = ["trial", "starter", "standard", "premium"];

/** Platform settings: plan pricing (live for new signups) + platform staff. */
export default async function PlatformSettings() {
  await requireConsole("settings");
  const [allPlans, prices, settings] = await Promise.all([
    db.select().from(plans),
    getPrices(),
    getSettings(),
  ]);
  const rows = STANDARD.map((k) => allPlans.find((p) => p.key === k)).filter(Boolean);

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title="Platform settings" sub="Plan pricing, messaging prices and settings" />
      <GoLive />

      <Card>
        <h2 className="font-semibold">Plan pricing</h2>
        <p className="mt-1 text-[14px] text-muted-foreground">
          Changes apply to new checkouts immediately; existing paid periods keep their price.
          Custom per-school plans are composed on each school&apos;s page.
        </p>
        <div className="mt-3">
          <DataTable head={["Plan", "GHS/term", "GHS/academic year", "Installation GHS", "Student cap", ""]}>
            {rows.map((p) => (
              <Tr key={p!.key}>
                <Td className="font-medium">{p!.name}</Td>
                <Td>
                  <form id={`plan-${p!.key}`} action={updatePlan.bind(null, p!.key)}>
                    <input name="priceTermGhs" type="number" step="0.01"
                      defaultValue={p!.pricePerTermPesewas / 100}
                      className="w-24 rounded-md border border-border px-2 py-1 text-sm" />
                  </form>
                </Td>
                <Td>
                  <input name="priceYearGhs" form={`plan-${p!.key}`} type="number" step="0.01"
                    defaultValue={p!.pricePerYearPesewas / 100}
                    className="w-24 rounded-md border border-border px-2 py-1 text-sm" />
                </Td>
                <Td>
                  <input name="installFeeGhs" form={`plan-${p!.key}`} type="number" step="0.01"
                    defaultValue={p!.installFeePesewas / 100}
                    className="w-24 rounded-md border border-border px-2 py-1 text-sm" />
                </Td>
                <Td>
                  <input name="studentCap" form={`plan-${p!.key}`} type="number"
                    defaultValue={p!.studentCap ?? ""} placeholder="unlimited"
                    className="w-28 rounded-md border border-border px-2 py-1 text-sm" />
                </Td>
                <Td>
                  <button form={`plan-${p!.key}`} className={btnGhostCls + " h-8 text-[13px]"}>Save</button>
                </Td>
              </Tr>
            ))}
          </DataTable>
        </div>
      </Card>

      <Card>
        <h2 className="font-semibold">Messaging prices</h2>
        <p className="mt-1 text-[14px] text-muted-foreground">
          Pesewas per message (per part for SMS). Price is what the school&apos;s wallet pays; cost is what
          mNotify charges us (2.7–3.5p by bundle size). Changes apply to the next send. Only SMS is paid.
        </p>
        <div className="mt-3">
          <DataTable head={["Channel", "Price (p)", "Cost (p)", ""]}>
            {CHANNELS.map((c) => (
              <Tr key={c}>
                <Td className="font-medium">{c === "sms" ? "SMS (mNotify)" : c === "push" ? "App notification" : c[0].toUpperCase() + c.slice(1)}</Td>
                <Td>
                  <form id={`price-${c}`} action={updatePriceSetting.bind(null, c)}>
                    <input name="price" type="number" min={0} defaultValue={prices[c].pricePesewas}
                      className="w-20 rounded-md border border-border px-2 py-1 text-sm" />
                  </form>
                </Td>
                <Td>
                  <input name="cost" form={`price-${c}`} type="number" min={0} defaultValue={prices[c].costPesewas}
                    className="w-20 rounded-md border border-border px-2 py-1 text-sm" />
                </Td>
                <Td><button form={`price-${c}`} className={btnGhostCls + " h-8 text-[13px]"}>Save</button></Td>
              </Tr>
            ))}
          </DataTable>
        </div>
      </Card>

      <Card>
        <h2 className="font-semibold">Messaging settings</h2>
        <form action={saveMessagingSettings} className="mt-3 grid gap-3 sm:grid-cols-2">
          {EDITABLE_SETTINGS.map(([key, label]) => (
            <label key={key} className="text-sm">{label}<br />
              <input name={key} defaultValue={settings[key]} className="mt-1 w-full rounded-md border border-border px-2 py-1.5 text-sm" />
            </label>
          ))}
          <button className={btnGhostCls + " sm:col-span-2"}>Save messaging settings</button>
        </form>
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4 text-sm">
          <form action={connectTelegram}><button className={btnGhostCls}>Connect Telegram bots</button></form>
          <span className="text-muted-foreground">
            {settings.ops_chat_id ? "Your alerts go to the chat that sent /start to the ops bot." : "Alerts are off until you send /start to the ops bot."}
          </span>
        </div>
      </Card>

      <p className="text-[13.5px] text-muted-foreground">Who may open the console, and which tabs: <a href="/platform/team" className="font-medium text-primary">Team</a>.</p>
    </div>
  );
}

/** Test money or real money: the one switch. */
async function GoLive() {
  const scope = await moneyScope();
  const live = scope.liveSince;
  const keys = paystackMode === "live" ? "live keys — real money" : paystackMode === "test" ? "test keys — no real money moves" : "not connected";
  return (
    <div id="go-live" className="mb-6">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">Real money</h2>
          <Badge tone={live ? "success" : "warning"}>{live ? "Live" : "Test mode"}</Badge>
        </div>
        <p className="mt-1 text-[14px] text-muted-foreground">
          Paystack is on <b>{keys}</b>. {scope.testIds.size} test school{scope.testIds.size === 1 ? "" : "s"} (marked on the school&apos;s page)
          {scope.testIds.size === 1 ? " is" : " are"} always left out of the numbers.
        </p>
        {live ? (
          <>
            <p className="mt-2 text-[15px]">
              Live since <b>{live.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Accra" })}</b>.
              Revenue, subscriptions, SMS sales, fees processed and every real school&apos;s SMS balance count only money from then on.
              The test rows before it are kept and shown as test.
            </p>
            <form action={setMoneyLive.bind(null, true)} className="mt-3">
              <ConfirmButton className={btnGhostCls} title="Go back to test mode?" confirmLabel="Back to test mode"
                body="Every payment counts again, the test money before go-live included, and schools' SMS balances include their test credit again.">
                Undo go-live
              </ConfirmButton>
            </form>
          </>
        ) : (
          <>
            <p className="mt-2 text-[15px]">
              Everything so far is test money. When real schools start paying — and Paystack is on live keys — press Go live:
              from that moment only real money counts, and every real school&apos;s SMS balance starts from GHS 0.
              Nothing is deleted, and it can be undone.
            </p>
            <form action={setMoneyLive.bind(null, false)} className="mt-3">
              <ConfirmButton className={btnCls} title="Go live now?" confirmLabel="Go live"
                body={`From now on only real money counts in the console, and every real school's SMS balance starts again from GHS 0 (test schools keep theirs).${paystackMode !== "live" ? " Paystack is still on test keys: switch PAYSTACK_SECRET_KEY to the live key in Vercel first, or real payments cannot come in." : ""}`}>
                Go live
              </ConfirmButton>
            </form>
          </>
        )}
      </Card>
    </div>
  );
}
