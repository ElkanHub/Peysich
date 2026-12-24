import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { SoftLink } from "@/ui/soft-link";
import { Amounts } from "./amounts";
import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { feeTypes, feeItems, scholarships, levels, terms, academicYears } from "@/db/schema";
import { requireModule, getCurrentTerm } from "@/core/school-context";
import { canFeeAction } from "@/core/access";
import { getFeesConfig } from "@/modules/fees/config";
import {
  addFeeType, updateFeeType, deleteFeeType, saveFeeAmounts, copyItemsFromTerm,
  addScholarship, deleteScholarship, saveFeesSettings,
} from "../actions";
import { Card, Field, PageHeader, Tabs, Empty, inputCls, btnCls, btnGhostCls } from "@/ui/kit";
import { SubmitButton } from "@/ui/feedback";

const KINDS = [["tuition", "Tuition"], ["feeding", "Feeding"], ["transport", "Transport"],
  ["exam", "Exam"], ["pta", "PTA"], ["admission", "Admission (bills once)"],
  ["fine", "Fine"], ["other", "Other"]] as const;

/** The fee catalog & money settings — admin-defined, no student in sight.
 *  Amounts here feed generation; issued invoices never change with them. */
export default async function FeesSetup({ params, searchParams }: { params: Promise<{ school: string }>; searchParams: Promise<{ v?: string; f?: string }> }) {
  const { school: slug } = await params;
  const sp = await searchParams;
  const view = ["types", "discounts", "pay"].includes(sp.v ?? "") ? sp.v! : "amounts";
  const { school, user } = await requireModule(slug, "fees", ["admin"]);
  if (!(await canFeeAction(school.id, user.id, user.role, "catalog"))) {
    return <Empty state="no-access" title="Fee amounts access needed"
      hint="Your login does not cover the fee amounts. Ask the head to switch it on under School settings." />;
  }
  const term = await getCurrentTerm(school.id);
  if (!term) return <Empty state="welcome" title="No academic year yet" hint="Fees belong to a term. Set your term dates first." action={<Link href="/settings?s=calendar" className={btnCls}>Set the dates</Link>} />;
  const cfg = getFeesConfig(school.settings);

  const [types, items, schols, lvs, allTerms, yrs] = await Promise.all([
    db.select().from(feeTypes).where(eq(feeTypes.schoolId, school.id)).orderBy(feeTypes.sortOrder, feeTypes.name),
    db.select().from(feeItems).where(and(eq(feeItems.schoolId, school.id), eq(feeItems.termId, term.id))),
    db.select().from(scholarships).where(eq(scholarships.schoolId, school.id)),
    db.select().from(levels).where(eq(levels.schoolId, school.id)).orderBy(levels.sortOrder),
    db.select().from(terms).where(eq(terms.schoolId, school.id)),
    db.select().from(academicYears).where(eq(academicYears.schoolId, school.id)),
  ]);
  const yearName = new Map(yrs.map((y) => [y.id, y.name]));
  const itemFor = (typeId: string, levelId: string) =>
    items.find((i) => i.feeTypeId === typeId && i.levelId === levelId && !i.classId);
  const fee = types.find((x) => x.id === sp.f) ?? types[0];
  const prevTerms = allTerms.filter((x) => x.id !== term.id && x.startsAt < term.startsAt)
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt)).slice(0, 3);

  return (
    <div className="max-w-4xl">
      <PageHeader title="Fee amounts" sub={`What the school charges in ${term.name}, ${term.year?.name}.`} back={{ href: "/fees", label: "Fees" }} />
      <Tabs active={view} tabs={[
        { key: "amounts", label: "Amounts", href: "/fees/setup" }, { key: "types", label: "Fee types", href: "/fees/setup?v=types" },
        { key: "discounts", label: "Discounts", href: "/fees/setup?v=discounts" }, { key: "pay", label: "Paying", href: "/fees/setup?v=pay" },
      ]} />

      {view === "amounts" && (types.length === 0 ? (
        <Card>
          <h2 className="text-[17px] font-semibold">What do parents pay for?</h2>
          <p className="mt-1 text-[15px] text-muted-foreground">Tap one to start. You can add the others after.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {[["Tuition", "tuition"], ["Feeding", "feeding"], ["PTA dues", "pta"], ["Exam fee", "exam"], ["Bus", "transport"]].map(([name, kind]) => (
              <form key={kind} action={addFeeType.bind(null, slug)}>
                <input type="hidden" name="name" value={name} /><input type="hidden" name="kind" value={kind} />
                {kind === "transport" && <input type="hidden" name="optional" value="on" />}
                <SubmitButton className={btnGhostCls} pendingText="Adding…">{name}</SubmitButton>
              </form>
            ))}
          </div>
        </Card>
      ) : (
        <Card className="max-w-2xl">
          {prevTerms.length > 0 && items.length === 0 && (
            <form action={copyItemsFromTerm.bind(null, slug, prevTerms[0].id)} className="mb-4 rounded-md bg-brand-soft p-3.5">
              <p className="text-[15px]">Same fees as last term? Copy them, then change what is different.</p>
              <SubmitButton className={btnCls + " mt-2.5"} pendingText="Copying…">Copy from {prevTerms[0].name}, {yearName.get(prevTerms[0].yearId)}</SubmitButton>
            </form>
          )}
          {types.length > 1 && (
            <nav aria-label="Fee" className="chip-row mb-4 flex flex-wrap gap-2">
              {types.map((tp) => <SoftLink key={tp.id} href={`/fees/setup?f=${tp.id}`} aria-current={tp.id === fee!.id ? "true" : undefined}
                className={cn("inline-flex min-h-10 items-center rounded-full border px-3.5 text-[14.5px] font-medium", tp.id === fee!.id ? "border-transparent bg-primary text-primary-foreground" : "border-border hover:bg-muted")}>{tp.name}</SoftLink>)}
            </nav>
          )}
          <h2 className="text-[17px] font-semibold">{fee!.name}</h2>
          <p className="mb-3 mt-0.5 text-[14.5px] text-muted-foreground">{fee!.recurring ? "Paid every term." : "Paid once, when a child joins."}{fee!.optional ? " Only children who ride the bus pay it." : ""} Leave a level empty if it does not pay.</p>
          <Amounts key={fee!.id} save={saveFeeAmounts.bind(null, slug, fee!.id)} fee={fee!.name}
            rows={lvs.map((l) => { const it = itemFor(fee!.id, l.id); return { id: l.id, name: l.name, ghs: it ? String(it.amountPesewas / 100) : "" }; })} />
        </Card>
      ))}

      <div className="max-w-2xl">
        {/* ── fee types ── */}
        {view === "types" && <Card>
          <h2 className="text-[17px] font-semibold">Fees the school charges</h2>
          <div className="mt-1 divide-y divide-border">
            {types.map((tp) => (
              <details key={tp.id} className="group">
                <summary className="flex min-h-14 cursor-pointer select-none items-center justify-between gap-3 py-2 [&::-webkit-details-marker]:hidden">
                  <span><span className="block text-[15.5px] font-medium">{tp.name}</span>
                    <span className="block text-[13.5px] text-muted-foreground">{tp.recurring ? "Every term" : "Once, when a child joins"}{tp.optional ? " · bus riders only" : ""}</span></span>
                  <ChevronDown size={16} className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                </summary>
                <form action={updateFeeType.bind(null, slug, tp.id)} className="grid grid-cols-2 gap-3 pb-4">
                  <Field label="Name"><input name="name" defaultValue={tp.name} required className={inputCls} /></Field>
                  <Field label="Kind"><select name="kind" defaultValue={tp.kind} className={inputCls}>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
                  <Field label="When it is paid"><select name="recurring" defaultValue={tp.recurring ? "termly" : "once"} className={inputCls}><option value="termly">Every term</option><option value="once">Once only</option></select></Field>
                  <label className="flex min-h-11 items-center gap-2 self-end text-[14.5px]"><input type="checkbox" name="optional" defaultChecked={tp.optional} /> Bus riders only</label>
                  <div className="col-span-2 flex items-center justify-between">
                    <SubmitButton className={btnGhostCls} pendingText="Saving…">Save</SubmitButton>
                    <SubmitButton formAction={deleteFeeType.bind(null, slug, tp.id)} className="min-h-10 px-2 text-[14px] font-medium text-danger" pendingText="Removing…">Remove {tp.name}</SubmitButton>
                  </div>
                </form>
              </details>
            ))}
            {types.length === 0 && <p className="py-3 text-[15px] text-muted-foreground">None yet. Add the first one below.</p>}
          </div>
          <form action={addFeeType.bind(null, slug)} className="mt-3 flex flex-wrap items-end gap-2 border-t border-border pt-3">
            <Field label="Add a fee"><input name="name" required placeholder="Feeding" className={inputCls} /></Field>
            <Field label="Kind">
              <select name="kind" className={inputCls}>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            </Field>
            <SubmitButton className={btnGhostCls}>Add</SubmitButton>
          </form>
        </Card>}

        {/* ── scholarships ── */}
        {view === "discounts" && <Card>
          <h2 className="text-[17px] font-semibold">Discounts and scholarships</h2>
          <p className="mt-1 text-[14.5px] text-muted-foreground">Make the discount here, then give it to a child on the child&apos;s page, under Fees.</p>
          <ul className="mt-2 divide-y divide-border text-sm">
            {schols.map((sc) => (
              <li key={sc.id} className="flex items-center justify-between gap-2 py-1.5">
                <span data-nums="">
                  <b>{sc.name}</b>
                  <span className="ml-2 text-muted-foreground">
                    {sc.kind === "percent" ? `${sc.value}% off` : `GHS ${(sc.value / 100).toFixed(2)} off`}
                    {sc.feeTypeId ? ` ${types.find((tp) => tp.id === sc.feeTypeId)?.name ?? ""}` : " the whole bill"}
                  </span>
                </span>
                <form action={deleteScholarship.bind(null, slug, sc.id)}>
                  <SubmitButton className="min-h-10 px-2 text-[14px] font-medium text-danger" pendingText="Removing…">Remove</SubmitButton>
                </form>
              </li>
            ))}
            {!schols.length && <li className="py-1.5 text-sm text-muted-foreground">None yet.</li>}
          </ul>
          <form action={addScholarship.bind(null, slug)} className="mt-3 grid grid-cols-2 gap-2 border-t border-border pt-3">
            <Field label="Name"><input name="name" required placeholder="Sibling discount" className={inputCls} /></Field>
            <Field label="Taken off">
              <select name="feeTypeId" className={inputCls}>
                <option value="">Whole bill</option>
                {types.map((tp) => <option key={tp.id} value={tp.id}>{tp.name} only</option>)}
              </select>
            </Field>
            <Field label="Percent or cedis">
              <select name="kind" className={inputCls}>
                <option value="percent">Percent off</option><option value="fixed">Fixed GHS off</option>
              </select>
            </Field>
            <Field label="How much"><input name="value" type="number" step="0.01" min="0.01" required className={inputCls} /></Field>
            <SubmitButton className={btnGhostCls + " col-span-2"}>Add discount</SubmitButton>
          </form>
        </Card>}
      </div>

      {view === "pay" && (
        <Card className="max-w-2xl">
          <h2 className="text-[17px] font-semibold">How parents pay you</h2>
          <p className="mt-1 text-[14.5px] text-muted-foreground">Parents see this on every bill and on their Fees page. They pay the school directly.</p>
          <form action={saveFeesSettings.bind(null, slug)} className="mt-4 space-y-4">
            <Field label="Ways to pay, one on each line">
              <textarea name="channelsText" rows={3} defaultValue={cfg.channelsText}
                placeholder={"MTN MoMo 024 XXX XXXX, name: YOUR SCHOOL\nCash at the school office"} className={inputCls} />
            </Field>
            <Field label="Phone to call and confirm before sending money">
              <input name="confirmPhone" type="tel" defaultValue={cfg.confirmPhone} placeholder="030 XXX XXXX" className={inputCls} />
            </Field>
            <Field label="Bills are due this many weeks after the term starts">
              <input name="dueWeeks" type="number" min={1} max={12} defaultValue={cfg.dueWeeks} className={inputCls + " max-w-28"} />
            </Field>
            <Field label="When a child who owes is leaving">
              <select name="clearanceGate" defaultValue={cfg.clearanceGate} className={inputCls}>
                <option value="warn">Show what is owed, and let me go on</option>
                <option value="block">Stop until it is paid or waived</option>
                <option value="off">Do not check</option>
              </select>
            </Field>
            <SubmitButton className={btnCls + " w-full sm:w-auto"} pendingText="Saving…">Save</SubmitButton>
            <p className="text-[13.5px] text-muted-foreground">A warning about fraud always shows beside these details, and receipts number themselves.</p>
          </form>
        </Card>
      )}
    </div>
  );
}
