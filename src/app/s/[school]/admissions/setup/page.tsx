import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { applicants, levels, classes, students } from "@/db/schema";
import { requireModule } from "@/core/school-context";
import { getIntakeConfig } from "@/modules/admissions/config";
import { Sheet, SheetForm } from "@/ui/sheet";
import { ConfirmButton } from "@/ui/confirm";
import { Card, Field, PageHeader, Row, RowList, inputCls, btnGhostCls } from "@/ui/kit";
import { fmtDate } from "@/lib/day";
import { saveIntakeSettings, addIntakeDoc, removeIntakeDoc } from "../actions";

/** Intake settings — seats, requirements, season. Configured once a year;
 *  seats make "seats left" real on the desk and in analytics. */
export default async function IntakeSetup({ params }: { params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const { school } = await requireModule(slug, "admissions", ["admin"]);
  const cfg = getIntakeConfig(school.settings);
  const [lvs, cls, roster, apps] = await Promise.all([
    db.select().from(levels).where(eq(levels.schoolId, school.id)).orderBy(levels.sortOrder),
    db.select().from(classes).where(eq(classes.schoolId, school.id)),
    db.select({ id: students.id, classId: students.classId }).from(students)
      .where(and(eq(students.schoolId, school.id), eq(students.status, "active"))),
    db.select({ levelId: applicants.levelId, status: applicants.status }).from(applicants)
      .where(eq(applicants.schoolId, school.id)),
  ]);
  const classLevel = new Map(cls.map((c) => [c.id, c.levelId]));
  const enrolled = new Map<string, number>();
  for (const s of roster) {
    const lid = s.classId ? classLevel.get(s.classId) : null;
    if (lid) enrolled.set(lid, (enrolled.get(lid) ?? 0) + 1);
  }
  const applying = new Map<string, number>();
  for (const a of apps) {
    if (["waitlist", "rejected", "admitted"].includes(a.status)) continue;
    applying.set(a.levelId, (applying.get(a.levelId) ?? 0) + 1);
  }

  return (
    <div className="max-w-3xl">
      <PageHeader title="Seats and documents" sub="How many children you can take, and what to collect from each." />
      <Card className="mb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="text-[16px] font-semibold">{cfg.open ? "Taking applications" : "Closed to applications"}</h2>
            <p className="text-[14.5px] text-muted-foreground">{[cfg.open && cfg.closesOn ? `Closes ${fmtDate(cfg.closesOn)}` : null, cfg.testRequired ? `Entrance test out of ${cfg.testMax}, pass mark ${cfg.testCutoff}` : "No entrance test"].filter(Boolean).join(". ")}.</p></div>
          <Sheet id="season" look="ghost" label="Change" title="Applications">
            <SheetForm action={saveIntakeSettings.bind(null, slug)} save="Save">
              <label className="flex min-h-11 items-center gap-2.5 text-[15.5px]"><input type="checkbox" name="open" defaultChecked={cfg.open} /> We are taking applications</label>
              <Field label="Last day to apply" optional><input name="closesOn" type="date" defaultValue={cfg.closesOn} className={inputCls} /></Field>
              <label className="flex min-h-11 items-center gap-2.5 text-[15.5px]"><input type="checkbox" name="testRequired" defaultChecked={cfg.testRequired} /> Children sit an entrance test</label>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Test is out of"><input name="testMax" type="number" min={1} defaultValue={cfg.testMax} className={inputCls} /></Field>
                <Field label="Pass mark"><input name="testCutoff" type="number" min={0} defaultValue={cfg.testCutoff} className={inputCls} /></Field>
              </div>
            </SheetForm>
          </Sheet>
        </div>
      </Card>

      <div className="mb-2.5 mt-6 flex items-center justify-between gap-3">
        <h2 className="text-[16px] font-semibold">Seats</h2>
        <Sheet id="seats" look="ghost" label="Change seats" title="Seats in each level" sub="Leave a level empty if there is no limit.">
          <SheetForm action={saveIntakeSettings.bind(null, slug)} save="Save seats">
            <input type="hidden" name="part" value="seats" />
            <div className="divide-y divide-border">
              {lvs.map((l) => (
                <label key={l.id} className="flex min-h-14 items-center justify-between gap-3 py-1.5">
                  <span><span className="block text-[15.5px] font-medium">{l.name}</span><span className="block text-[13.5px] text-muted-foreground" data-nums="">{enrolled.get(l.id) ?? 0} there now</span></span>
                  <input name={`seat_${l.id}`} type="number" min={1} inputMode="numeric" defaultValue={cfg.seats[l.id] ?? ""} className={inputCls + " !w-24 text-right"} />
                </label>
              ))}
            </div>
          </SheetForm>
        </Sheet>
      </div>
      <RowList>
        {lvs.map((l) => {
          const cap = cfg.seats[l.id], enr = enrolled.get(l.id) ?? 0, want = applying.get(l.id) ?? 0, left = cap ? Math.max(0, cap - enr) : null;
          return <Row key={l.id} title={l.name} sub={`${enr} there now${want ? `, ${want} asking to join` : ""}`}
            trailing={<span className={`text-[14.5px] ${left === null ? "text-muted-foreground" : left <= 2 ? "font-semibold text-warning" : "font-medium"}`} data-nums="">{left === null ? "No limit" : left === 0 ? "Full" : `${left} of ${cap} left`}</span>} />;
        })}
      </RowList>

      <div className="mb-2.5 mt-6 flex items-center justify-between gap-3">
        <h2 className="text-[16px] font-semibold">Papers to collect</h2>
        <Sheet id="paper" look="ghost" label="Add a paper" title="Add a paper to collect">
          <SheetForm action={addIntakeDoc.bind(null, slug)} save="Add" pending="Adding…">
            <Field label="What is it called?"><input name="label" required placeholder="Birth certificate" className={inputCls} /></Field>
            <Field label="Who needs it?" optional><input name="note" placeholder="All levels" className={inputCls} /></Field>
          </SheetForm>
        </Sheet>
      </div>
      <RowList>
        {cfg.docs.map((d) => (
          <Row key={d.key} title={d.label} sub={d.note} trailing={
            <form action={removeIntakeDoc.bind(null, slug, d.key)}><ConfirmButton danger className={btnGhostCls + " text-danger"} title={`Stop asking for ${d.label}?`} body="It comes off every application's list." confirmLabel="Remove it">Remove</ConfirmButton></form>} />
        ))}
      </RowList>
    </div>
  );
}
