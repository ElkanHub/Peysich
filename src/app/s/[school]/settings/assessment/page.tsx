import { Fragment } from "react";
import { SectionPick } from "../section-pick";
import { requireModule } from "@/core/school-context";
import { getStructure, SECTIONS, SECTION_LABELS, type Section } from "@/core/academics";
import { Sheet, SheetForm, SheetRemove } from "@/ui/sheet";
import { Field, PageHeader, Row, RowList, SectionHead, inputCls } from "@/ui/kit";
import {
  saveScheme, saveSkillScale, addSkillArea, renameSkillArea, deleteSkillArea,
} from "./actions";

/** ONE home for how each section is assessed: preschool configures the skills
 *  list and its rating scale; primary/JHS configure the named tests + exam
 *  whose weights must land on exactly 100. */
export default async function AssessmentScheme({ params, searchParams }: {
  params: Promise<{ school: string }>;
  searchParams: Promise<{ s?: string }>;
}) {
  const { school: slug } = await params;
  const sp = await searchParams;
  const { school } = await requireModule(slug, "assessment", ["admin"]);
  const S = await getStructure(school.id);
  const section = (SECTIONS.includes(sp.s as Section) ? sp.s : "primary") as Section;
  const skills = section === "preschool";
  const comps = S.componentsFor(section);
  const total = comps.reduce((a, c) => a + c.weight, 0);
  const scale = S.skillScaleFor(section);

  return (
    <div className="max-w-3xl">
      <PageHeader title="Tests and exams" sub="What each part of the school is marked on." action={skills ? (
        <Sheet id="new" label="Add a skill" title="Add a skill">
          <SheetForm action={addSkillArea.bind(null, slug)} save="Add skill" pending="Adding…">
            <Field label="Name"><input name="name" required placeholder="Listening and attention" className={inputCls} /></Field>
          </SheetForm>
        </Sheet>
      ) : (
        <Sheet id="edit" key={section} label="Change the tests" title={`How ${SECTION_LABELS[section]} is marked`} sub="Together they must make exactly 100.">
          <SheetForm action={saveScheme.bind(null, slug)} save="Save">
            <input type="hidden" name="section" value={section} />
            <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-center gap-x-3 gap-y-2.5">
              <span className="text-[14px] font-medium text-foreground/80">Name</span><span className="text-[14px] font-medium text-foreground/80">Counts for</span>
              {comps.map((c) => (
                <Fragment key={c.id}>
                  <input name={`name_${c.id}`} aria-label="Name" defaultValue={c.name} className={inputCls} />
                  <input name={`weight_${c.id}`} aria-label={`${c.name} counts for`} type="number" min={0} max={100} defaultValue={c.weight} className={inputCls} data-nums="" />
                </Fragment>
              ))}
              <input name="newName" aria-label="Add a test" placeholder="Add a test (optional)" className={inputCls} />
              <input name="newWeight" aria-label="The new test counts for" type="number" min={0} max={100} className={inputCls} />
            </div>
            {comps.some((c) => !c.isExam) && (
              <div role="group" aria-label="Remove a test" className="rounded-md bg-danger-soft px-3.5 py-2.5 text-[15px]">
                <p className="pb-1 text-[14.5px] font-medium text-danger">Remove a test</p>
                {comps.filter((c) => !c.isExam).map((c) => <label key={c.id} className="flex min-h-10 items-center gap-2.5"><input type="checkbox" name={`del_${c.id}`} /> {c.name}</label>)}
                <label className="flex min-h-10 items-start gap-2.5 border-t border-danger/20 pt-2"><input type="checkbox" name="confirmDelete" className="mt-1" /> Remove it even if marks are already entered</label>
              </div>
            )}
          </SheetForm>
        </Sheet>
      )} />

      <SectionPick section={section} href={(s) => `?s=${s}`} />

      {skills ? (
        <>
          <RowList>
            <Sheet id="scale" look="row" rowTitle="How a child is rated" rowSub={scale.join(", ")} title="How a child is rated" sub="Lowest first. Empty a box to remove that step.">
              <SheetForm action={saveSkillScale.bind(null, slug)} save="Save">
                <input type="hidden" name="section" value={section} />
                {scale.map((l, i) => <Field key={i} label={`Step ${i + 1}`}><input name="label" defaultValue={l} className={inputCls} /></Field>)}
                <Field label="Add a step" optional><input name="label" className={inputCls} /></Field>
              </SheetForm>
            </Sheet>
          </RowList>
          <SectionHead title="Skills" sub="every preschool child is rated on these" />
          <RowList>
            {S.skillDomains.map((d) => (
              <Sheet key={d.id} id={`skill-${d.id}`} look="row" rowTitle={d.name} title={d.name}>
                <SheetForm action={renameSkillArea.bind(null, slug, d.id)} save="Save">
                  <Field label="Name"><input name="name" required defaultValue={d.name} className={inputCls} /></Field>
                  <SheetRemove action={deleteSkillArea.bind(null, slug, d.id)} label="Remove this skill" title={`Remove ${d.name}?`} body="It comes off the skills grid.">
                    <label className="flex items-start gap-2.5 rounded-md bg-danger-soft px-3 py-2.5 text-[14.5px]"><input type="checkbox" name="confirm" className="mt-1" /> Remove the ratings children already have in it too.</label>
                  </SheetRemove>
                </SheetForm>
              </Sheet>
            ))}
          </RowList>
        </>
      ) : (
        <>
          <RowList>
            {comps.map((c) => <Row key={c.id} title={c.name} sub={c.isExam ? "Goes out with the report card" : undefined} trailing={<b className="text-[16px]" data-nums="">{c.weight}</b>} />)}
            <Row title="Together" trailing={<b className={`text-[16px] ${total === 100 ? "text-success" : "text-danger"}`} data-nums="">{total} of 100</b>} />
          </RowList>
          <p className="mt-3 px-1 text-[14.5px] text-muted-foreground">Teachers can mark a test out of any number. We work out the rest.</p>
        </>
      )}
    </div>
  );
}
