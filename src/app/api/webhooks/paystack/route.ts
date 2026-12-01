import { NextRequest, NextResponse } from "next/server";
import { validWebhookSignature } from "@/lib/paystack";
import { applySubscription, applyFeePayment } from "@/core/billing";
import { asCycle } from "@/core/plan-const";
import { creditTopUp, topUpAmountFromReference } from "@/messaging/wallet";
import { markInstallationPaid } from "@/core/installation";

/** Paystack webhook: charge.success with metadata {schoolId, planKey}.
 *  Idempotent (reference-keyed); reconciliation cron re-verifies daily. */
export async function POST(req: NextRequest) {
  const body = await req.text();
  if (!validWebhookSignature(body, req.headers.get("x-paystack-signature")))
    return NextResponse.json({ error: "bad signature" }, { status: 401 });
  const evt = JSON.parse(body);
  if (evt.event === "charge.success") {
    const m = evt.data?.metadata ?? {};
    if (m.kind === "fee") await applyFeePayment(evt.data.reference);
    else if (m.kind === "install" && m.schoolId) await markInstallationPaid(m.schoolId, "Paystack"); // idempotent
    else if (m.kind === "wallet" && m.schoolId) {
      // credit the bundle, not the charge: Paystack's fee rode on top. Never more than was paid.
      const credit = topUpAmountFromReference(evt.data.reference);
      if (credit > 0 && Number(evt.data.amount) >= credit)
        await creditTopUp(m.schoolId, credit, evt.data.reference); // idempotent by reference
    }
    else if (m.schoolId && m.planKey)
      await applySubscription(m.schoolId, m.planKey, evt.data.reference, asCycle(m.cycle));
  }
  return NextResponse.json({ ok: true });
}
