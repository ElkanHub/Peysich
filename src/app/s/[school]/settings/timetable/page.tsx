import { SectionPick } from "../section-pick";
import Link from "next/link";
import { requireModule } from "@/core/school-context";
import {
  getStructure, SECTIONS, SECTION_LABELS, type Section,
} from "@/core/academics";
import { Sheet, SheetForm, SheetRemove } from "@/ui/sheet";
import { Empty, Field, PageHeader, RowList, SectionHead, Tabs, inputCls } from "@/ui/kit";
import {
  setSectionMode, addSlot, saveSlot, deleteSlot, saveSectionSubjects, saveClassDeviation,
} from "./actions";

const KINDS = ["teaching", "assembly", "break", "lunch"] as const;
const KIND_WORDS = { teaching: "Lesson", assembly: "Assembly", break: "Break", lunch: "Lunch" };
const t2v = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** ONE home for how each section's school day works: teaching mode, the day
 *  skeleton every timetable renders from, and the subject set every class in
 *  the section inherits (with per-class deviations as the exception). */
export default async function DayPlanSettings({ params, searchParams }: {
  params: Promise<{ school: string }>;
  searchParams: Promise<{ s?: string; v?: string; cls?: string }>;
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

  const slotFields = (name: string | undefined, kind: string, start: string, end: string) => <>
    <input type="hidden" name="section" value={section} />
    <Field label="Name"><input name="name" defaultValue={name} placeholder={`Period ${slots.filter((x) => x.kind === "teaching").length + 1}`} required className={inputCls} /></Field>
    <Field label="Kind"><select name="kind" defaultValue={kind} className={inputCls}>{KINDS.map((k) => <option key={k} value={k}>{KIND_WORDS[k]}</option>)}</select></Field>
    <div className="grid grid-cols-2 gap-3">
      <Field label="Starts"><input name="start" type="time" defaultValue={start} required className={inputCls} /></Field>
      <Field label="Ends"><input name="end" type="time" defaultValue={end} required className={inputCls} /></Field>
    </div>
  </>;
  const lastEnd = slots.length ? Math.max(...slots.map((x) => x.endMin)) : 450;
  const subjectTicks = (on: (id: string) => boolean) => (
    <div className="divide-y divide-border">
      {S.subjects.map((s) => <label key={s.id} className="flex min-h-12 items-center gap-3 text-[15.5px]"><input type="checkbox" name="subjectId" value={s.id} defaultChecked={on(s.id)} /> {s.name}</label>)}
    </div>
  );

  return (
    <div className="max-w-3xl">
      <PageHeader title="The school day" sub="Periods, breaks and subjects. The timetable and score sheets follow it." action={view === "day" ? (
        <Sheet id="new" label="Add a period" title="Add a period or a break">
          <SheetForm action={addSlot.bind(null, slug)} save="Add it" pending="Adding…">{slotFields(undefined, "teaching", t2v(lastEnd), t2v(lastEnd + 40))}</SheetForm>
        </Sheet>
      ) : undefined} />

      <Tabs active={view} tabs={[
        { key: "day", label: "The day", href: `?s=${section}&v=day` }, { key: "subjects", label: "Subjects", href: `?s=${section}&v=subjects` },
        { key: "how", label: "Teaching", href: `?s=${section}&v=how` },
      ]} />
      <SectionPick section={section} href={(s) => `?s=${s}&v=${view}`} />

      {view === "how" && <>
        <RowList>
          <Sheet id="how" look="row" rowTitle={mode === "class_teacher" ? "One teacher per class" : "Subject teachers"}
            rowSub={mode === "class_teacher" ? "The class teacher takes every lesson" : "Different teachers come in for different subjects"} title={`How ${SECTION_LABELS[section]} is taught`}>
            <SheetForm action={setSectionMode.bind(null, slug)} save="Save">
              <input type="hidden" name="section" value={section} />
              {([["class_teacher", "One teacher per class", "The class teacher takes every lesson."], ["subject_teaching", "Subject teachers", "Different teachers come in for different subjects."]] as const).map(([v, l, hint]) => (
                <label key={v} className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3.5 has-[:checked]:border-primary has-[:checked]:bg-brand-soft">
                  <input type="radio" name="mode" value={v} defaultChecked={mode === v} className="mt-1" />
                  <span><span className="block text-[15.5px] font-semibold">{l}</span><span className="block text-[14.5px] text-muted-foreground">{hint}</span></span>
                </label>
              ))}
            </SheetForm>
          </Sheet>
        </RowList>
        <p className="mt-3 px-1"><Link href="/staff/allocations" className="text-[14.5px] font-medium text-primary">Choose who teaches what</Link></p>
      </>}

      {/* ── the day: one line a period ── */}
      {view === "day" && (slots.length === 0 ? <Empty title="Nothing yet" hint="Add the first period of the day." /> : (
        <RowList>
          {slots.map((sl) => (
            <Sheet key={sl.id} id={`slot-${sl.id}`} look="row" title={sl.name} sub={KIND_WORDS[sl.kind as keyof typeof KIND_WORDS] ?? "Lesson"}
              rowTitle={<span className={sl.kind === "teaching" ? "" : "font-normal text-muted-foreground"}>{sl.name}</span>} rowEnd={<span className="text-muted-foreground" data-nums="">{t2v(sl.startMin)} to {t2v(sl.endMin)}</span>}>
              <SheetForm action={saveSlot.bind(null, slug, sl.id)} save="Save">
                {slotFields(sl.name, sl.kind, t2v(sl.startMin), t2v(sl.endMin))}
                <SheetRemove action={deleteSlot.bind(null, slug, sl.id, section)} label="Remove it" title={`Remove ${sl.name}?`} body="Lessons placed in it come off the timetable too." />
              </SheetForm>
            </Sheet>
          ))}
        </RowList>
      ))}

      {view === "subjects" && <>
        <RowList>
          <Sheet id="subjects" look="row" rowTitle={`All ${SECTION_LABELS[section]} classes`} rowSub={S.subjects.filter((s) => secSubjectIds.has(s.id)).map((s) => s.name).join(", ") || "No subjects chosen"} title={`What ${SECTION_LABELS[section]} studies`} sub="Every class here studies these.">
            <SheetForm action={saveSectionSubjects.bind(null, slug)} save="Save subjects">
              <input type="hidden" name="section" value={section} />
              {subjectTicks((id) => secSubjectIds.has(id))}
              <p className="text-[14.5px] text-muted-foreground">Not on the list? <Link href="/settings?s=subjects&open=new" className="font-medium text-primary">Add a subject</Link>.</p>
            </SheetForm>
          </Sheet>
        </RowList>
        <SectionHead title="Classes that differ" sub="change one only if it studies something else" />
        <RowList>
          {sectionClasses.map((c) => {
            const eff = S.effectiveSubjectIds(c.id), differs = S.overrides.some((o) => o.classId === c.id);
            return (
              <Sheet key={c.id} id={`class-${c.id}`} look="row" rowTitle={c.name} rowSub={differs ? "Has its own list" : "Same as the others"} rowEnd={<span className="text-muted-foreground" data-nums="">{eff.length} subjects</span>} title={`What ${c.name} studies`}>
                <SheetForm action={saveClassDeviation.bind(null, slug, c.id)} save="Save">{subjectTicks((id) => eff.includes(id))}</SheetForm>
              </Sheet>
            );
          })}
        </RowList>
        {sectionClasses.length === 0 && <p className="px-1 text-[14.5px] text-muted-foreground">No classes in this part of the school yet.</p>}
      </>}
    </div>
  );
}
