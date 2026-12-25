import { Facts } from "@/ui/person";
import { ConfirmButton } from "@/ui/confirm";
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
import { Sheet, SheetForm, SheetRemove } from "@/ui/sheet";
import { Card, Field, PageHeader, Row, RowList, Tabs, Empty, inputCls, btnCls, btnGhostCls } from "@/ui/kit";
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

  const feeFields = (tp?: typeof types[number]) => <>
    <Field label="What is it called?"><input name="name" defaultValue={tp?.name} required placeholder="Feeding" className={inputCls} /></Field>
    <Field label="Kind"><select name="kind" defaultValue={tp?.kind} className={inputCls}>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
    {tp && <Field label="When it is paid"><select name="recurring" defaultValue={tp.recurring ? "termly" : "once"} className={inputCls}><option value="termly">Every term</option><option value="once">Once only</option></select></Field>}
    <label className="flex min-h-11 items-center gap-2.5 text-[15.5px]"><input type="checkbox" name="optional" defaultChecked={tp?.optional} /> Only children who ride the bus pay it</label>
  </>;
  const action = view === "types" || (view === "amounts" && types.length > 0) ? (
    <Sheet id="new" label="Add a fee" title="Add a fee"><SheetForm action={addFeeType.bind(null, slug)} save="Add fee" pending="Adding…">{feeFields()}</SheetForm></Sheet>
  ) : view === "discounts" ? (
    <Sheet id="new" label="Add a discount" title="Add a discount or scholarship">
      <SheetForm action={addScholarship.bind(null, slug)} save="Add discount" pending="Adding…">
        <Field label="Name"><input name="name" required placeholder="Sibling discount" className={inputCls} /></Field>
        <Field label="Taken off">
          <select name="feeTypeId" className={inputCls}><option value="">The whole bill</option>{types.map((tp) => <option key={tp.id} value={tp.id}>{tp.name} only</option>)}</select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="How much"><input name="value" type="number" step="0.01" min="0.01" inputMode="decimal" required className={inputCls} /></Field>
          <Field label="In"><select name="kind" className={inputCls}><option value="percent">Percent</option><option value="fixed">Ghana cedis</option></select></Field>
        </div>
      </SheetForm>
    </Sheet>
  ) : view === "pay" ? (
    <Sheet id="pay" label="Change" title="How parents pay you">
      <SheetForm action={saveFeesSettings.bind(null, slug)} save="Save">
        <Field label="Ways to pay, one on each line">
          <textarea name="channelsText" rows={4} defaultValue={cfg.channelsText} placeholder={"MTN MoMo 024 XXX XXXX, name: YOUR SCHOOL\nCash at the school office"} className={inputCls} />
        </Field>
        <Field label="Phone to call and confirm before sending money"><input name="confirmPhone" type="tel" defaultValue={cfg.confirmPhone} placeholder="030 XXX XXXX" className={inputCls} /></Field>
        <Field label="Weeks into the term when bills are due"><input name="dueWeeks" type="number" min={1} max={12} defaultValue={cfg.dueWeeks} className={inputCls + " !w-28"} /></Field>
        <Field label="When a child who owes is leaving">
          <select name="clearanceGate" defaultValue={cfg.clearanceGate} className={inputCls}>
            <option value="warn">Show what is owed, and let me go on</option>
            <option value="block">Stop until it is paid or waived</option>
            <option value="off">Do not check</option>
          </select>
        </Field>
      </SheetForm>
    </Sheet>
  ) : undefined;

  return (
    <div className="max-w-4xl">
      <PageHeader title="Fee amounts" sub={`What the school charges in ${term.name}, ${term.year?.name}.`} action={action} />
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

      {view === "types" && (types.length === 0 ? <Empty title="No fees yet" hint="Add what parents pay for: tuition, feeding, PTA dues." /> : (
        <RowList className="max-w-2xl">
          {types.map((tp) => (
            <Sheet key={tp.id} id={`fee-${tp.id}`} look="row" rowTitle={tp.name} rowSub={`${tp.recurring ? "Every term" : "Once, when a child joins"}${tp.optional ? ", bus riders only" : ""}`} title={tp.name}>
              <SheetForm action={updateFeeType.bind(null, slug, tp.id)} save="Save">
                {feeFields(tp)}
                <SheetRemove action={deleteFeeType.bind(null, slug, tp.id)} label="Remove this fee" title={`Remove ${tp.name}?`} body="Its amounts go too. Bills already made keep it." />
              </SheetForm>
            </Sheet>
          ))}
        </RowList>
      ))}

      {view === "discounts" && (schols.length === 0 ? <Empty title="No discounts yet" hint="Make a discount here, then give it to a child on the child's page, under Fees." /> : <>
        <RowList className="max-w-2xl">
          {schols.map((sc) => (
            <Row key={sc.id} title={sc.name} sub={`${sc.kind === "percent" ? `${sc.value}% off` : `GHS ${(sc.value / 100).toFixed(2)} off`} ${sc.feeTypeId ? types.find((tp) => tp.id === sc.feeTypeId)?.name ?? "" : "the whole bill"}`}
              trailing={<form action={deleteScholarship.bind(null, slug, sc.id)}><ConfirmButton danger className={btnGhostCls + " text-danger"} title={`Remove ${sc.name}?`} body="Children who have it pay the full amount on bills made from now on." confirmLabel="Remove it">Remove</ConfirmButton></form>} />
          ))}
        </RowList>
        <p className="mt-3 px-1 text-[14.5px] text-muted-foreground">Give a discount to a child on the child&apos;s page, under Fees.</p>
      </>)}

      {view === "pay" && (
        <Card className="max-w-2xl">
          <h2 className="text-[16px] font-semibold">How parents pay you</h2>
          <p className="mt-1 text-[14.5px] text-muted-foreground">They see this on every bill, beside a warning about fraud, and pay the school directly.</p>
          <Facts missing="Tap Change to add them." rows={[
            ["Ways to pay", cfg.channelsText ? <span className="whitespace-pre-line">{cfg.channelsText}</span> : null], ["Call to confirm", cfg.confirmPhone],
            ["Bills are due", `${cfg.dueWeeks} week${cfg.dueWeeks === 1 ? "" : "s"} into the term`],
            ["A child who owes is leaving", cfg.clearanceGate === "block" ? "Stop until it is paid" : cfg.clearanceGate === "off" ? "Do not check" : "Show it, and go on"],
          ]} />
        </Card>
      )}
    </div>
  );
}
