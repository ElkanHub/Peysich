import { ChevronDown } from "lucide-react";
import { SectionPick } from "../section-pick";
import Link from "next/link";
import { requireModule } from "@/core/school-context";
import {
  getStructure, SECTIONS, SECTION_LABELS, type Section,
} from "@/core/academics";
import { PageHeader, Card, Badge, Tabs, Field, inputCls, btnCls, btnGhostCls } from "@/ui/kit";
import { SubmitButton } from "@/ui/feedback";
import {
  setSectionMode, addSlot, saveSlot, deleteSlot, saveSectionSubjects, saveClassDeviation,
} from "./actions";

const ERR: Record<string, string> = {
  times: "The end time must come after the start time.",
};
const KINDS = ["teaching", "assembly", "break", "lunch"] as const;
const KIND_WORDS = { teaching: "Lesson", assembly: "Assembly", break: "Break", lunch: "Lunch" };
const t2v = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** ONE home for how each section's school day works: teaching mode, the day
 *  skeleton every timetable renders from, and the subject set every class in
 *  the section inherits (with per-class deviations as the exception). */
export default async function DayPlanSettings({ params, searchParams }: {
  params: Promise<{ school: string }>;
  searchParams: Promise<{ s?: string; v?: string; cls?: string; err?: string }>;
}) {
  const { school: slug } = await params;
  const sp = await searchParams;
  const { school } = await requireModule(slug, "timetable", ["admin"]);
  const S = await getStructure(school.id);

  const section = (SECTIONS.includes(sp.s as Section) ? sp.s : "primary") as Section;
  const view = sp.cls || sp.v === "subjects" ? "subjects" : sp.v === "how" ? "how" : "day";
  const mode = S.modeBySection.get(section) ?? "subject_teaching";
  const slots = S.slotsBySection(section);
  const secSubjectIds = new Set(S.subsBySection.get(section) ?? []);
  const sectionClasses = S.classes
    .filter((c) => S.sectionOfClass(c) === section)
    .sort((a, b) => a.name.localeCompare(b.name));
  const openCls = sectionClasses.find((c) => c.id === sp.cls);

  return (
    <div className="max-w-3xl">
      <PageHeader title="The school day" sub="Periods, breaks and subjects. The timetable and score sheets follow it." back={{ href: "/settings", label: "School settings" }} />

      {sp.err && ERR[sp.err] && (
        <p className="mb-4 rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">{ERR[sp.err]}</p>
      )}

      <SectionPick section={section} href={(s) => `?s=${s}&v=${view}`} />
      <Tabs active={view} tabs={[
        { key: "day", label: "The day", href: `?s=${section}&v=day` }, { key: "subjects", label: "Subjects", href: `?s=${section}&v=subjects` },
        { key: "how", label: "Teaching", href: `?s=${section}&v=how` },
      ]} />

      {/* ── teaching mode ── */}
      {view === "how" && <Card>
        <h2 className="font-semibold">How {SECTION_LABELS[section]} is taught</h2>
        <form action={setSectionMode.bind(null, slug)} className="mt-3 space-y-2.5">
          <input type="hidden" name="section" value={section} />
          <label className="flex items-start gap-2.5 text-[15.5px]">
            <input type="radio" name="mode" value="class_teacher" defaultChecked={mode === "class_teacher"} className="mt-0.5" />
            <span><b>One teacher per class.</b> The class teacher takes every lesson.</span>
          </label>
          <label className="flex items-start gap-2.5 text-[15.5px]">
            <input type="radio" name="mode" value="subject_teaching" defaultChecked={mode === "subject_teaching"} className="mt-0.5" />
            <span><b>Subject teachers.</b> Different teachers come in for different subjects. Choose them under <Link href="/staff/allocations" className="font-medium text-primary">Who teaches what</Link>.</span>
          </label>
          <SubmitButton className={btnCls} pendingText="Saving…">Save</SubmitButton>
        </form>
      </Card>}

      {/* ── day skeleton: one line a period, opened to change it ── */}
      {view === "day" && <Card>
        <h2 className="text-[17px] font-semibold">The {SECTION_LABELS[section]} day</h2>
        <p className="mt-0.5 text-[14.5px] text-muted-foreground">Tap a line to change it.</p>
        <ul className="mt-2 divide-y divide-border">
          {slots.map((sl) => (
            <li key={sl.id}>
              <details className="group">
                <summary className="flex min-h-12 cursor-pointer select-none items-center gap-4 py-1.5 text-[15.5px] [&::-webkit-details-marker]:hidden">
                  <span className="w-[6.4rem] shrink-0 whitespace-nowrap text-muted-foreground" data-nums="">{t2v(sl.startMin)}–{t2v(sl.endMin)}</span>
                  <span className={`min-w-0 flex-1 truncate ${sl.kind === "teaching" ? "font-medium" : "text-muted-foreground"}`}>{sl.name}</span>
                  <ChevronDown size={16} className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                </summary>
                <form action={saveSlot.bind(null, slug, sl.id)} className="grid grid-cols-2 gap-3 pb-4 pt-1">
                  <input type="hidden" name="section" value={section} />
                  <Field label="Name"><input name="name" defaultValue={sl.name} required className={inputCls} /></Field>
                  <Field label="Kind"><select name="kind" defaultValue={sl.kind} className={inputCls}>{KINDS.map((k) => <option key={k} value={k}>{KIND_WORDS[k]}</option>)}</select></Field>
                  <Field label="Starts"><input name="start" type="time" defaultValue={t2v(sl.startMin)} required className={inputCls} /></Field>
                  <Field label="Ends"><input name="end" type="time" defaultValue={t2v(sl.endMin)} required className={inputCls} /></Field>
                  <div className="col-span-2 flex items-center justify-between gap-3">
                    <SubmitButton className={btnGhostCls} pendingText="Saving…">Save</SubmitButton>
                    <SubmitButton formAction={deleteSlot.bind(null, slug, sl.id, section)} className="min-h-10 px-2 text-[14px] font-medium text-danger" pendingText="Removing…">Remove it and its lessons</SubmitButton>
                  </div>
                </form>
              </details>
            </li>
          ))}
          {slots.length === 0 && <li className="py-3 text-[15px] text-muted-foreground">Nothing yet. Add the first period below.</li>}
        </ul>
        <form action={addSlot.bind(null, slug)} className="mt-2 grid grid-cols-2 gap-3 border-t border-border pt-4">
          <p className="col-span-2 text-[15.5px] font-semibold">Add a period or a break</p>
          <input type="hidden" name="section" value={section} />
          <Field label="Name"><input name="name" placeholder={`Period ${slots.filter((x) => x.kind === "teaching").length + 1}`} required className={inputCls} /></Field>
          <Field label="Kind"><select name="kind" className={inputCls}>{KINDS.map((k) => <option key={k} value={k}>{KIND_WORDS[k]}</option>)}</select></Field>
          <Field label="Starts"><input name="start" type="time" defaultValue={slots.length ? t2v(Math.max(...slots.map((x) => x.endMin))) : "07:30"} required className={inputCls} /></Field>
          <Field label="Ends"><input name="end" type="time" defaultValue={slots.length ? t2v(Math.max(...slots.map((x) => x.endMin)) + 40) : "08:10"} required className={inputCls} /></Field>
          <SubmitButton className={btnCls + " col-span-2 sm:justify-self-start"} pendingText="Adding…">Add it</SubmitButton>
        </form>
      </Card>}

      {/* ── section subject set ── */}
      {view === "subjects" && <>
      <Card className="mb-5">
        <h2 className="font-semibold">{SECTION_LABELS[section]} subjects</h2>
        <p className="mt-1 text-[13.5px] text-muted-foreground">
          Tick what {SECTION_LABELS[section]} classes study. A subject not on the list? Add it under{" "}
          <Link href="/settings?s=subjects" className="font-medium text-primary">Subjects</Link>.
        </p>
        <form action={saveSectionSubjects.bind(null, slug)} className="mt-3">
          <input type="hidden" name="section" value={section} />
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {S.subjects.map((s) => (
              <label key={s.id} className="flex items-center gap-2 rounded-md border border-border min-h-11 px-3 text-[15px]">
                <input type="checkbox" name="subjectId" value={s.id} defaultChecked={secSubjectIds.has(s.id)} />
                {s.name}
              </label>
            ))}
          </div>
          <SubmitButton className={btnCls + " mt-3"} pendingText="Saving…">Save subjects</SubmitButton>
        </form>
      </Card>

      {/* ── per-class deviations ── */}
      <Card>
        <h2 className="font-semibold">Classes in {SECTION_LABELS[section]}</h2>
        <p className="mt-1 text-[13.5px] text-muted-foreground">
          Every class studies the list above. Change one only if it is different.
        </p>
        <ul className="mt-3 divide-y divide-border text-sm">
          {sectionClasses.map((c) => {
            const eff = S.effectiveSubjectIds(c.id);
            const deviates = S.overrides.some((o) => o.classId === c.id);
            return (
              <li key={c.id} className="py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{c.name}</span>
                  <span className="flex items-center gap-2">
                    <span className="text-[13px] text-muted-foreground" data-nums="">{eff.length} subjects</span>
                    {deviates && <Badge tone="warning">different</Badge>}
                    <Link href={`?s=${section}&v=subjects&cls=${c.id}`} className="text-[13.5px] font-medium text-primary">
                      {openCls?.id === c.id ? "Editing" : "Change"}
                    </Link>
                  </span>
                </div>
                {openCls?.id === c.id && (
                  <form action={saveClassDeviation.bind(null, slug, c.id)}
                    className="mt-2 rounded-md border border-border p-3">
                    <p className="mb-2 text-[13px] text-muted-foreground">
                      Tick exactly what <b>{c.name}</b> studies .
                    </p>
                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                      {S.subjects.map((s) => (
                        <label key={s.id} className="flex items-center gap-2 text-[14px]">
                          <input type="checkbox" name="subjectId" value={s.id}
                            defaultChecked={eff.includes(s.id)} />
                          {s.name}
                        </label>
                      ))}
                    </div>
                    <div className="mt-3 flex gap-2">
                      <SubmitButton className={btnCls} pendingText="Saving…">Save {c.name}</SubmitButton>
                      <Link href={`?s=${section}&v=subjects`} className={btnGhostCls}>Close</Link>
                    </div>
                  </form>
                )}
              </li>
            );
          })}
          {sectionClasses.length === 0 && (
            <li className="py-2 text-muted-foreground">No classes in this section yet.</li>
          )}
        </ul>
      </Card>
      </>}
    </div>
  );
}
