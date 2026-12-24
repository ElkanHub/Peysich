import { Fragment } from "react";
import { SectionPick } from "../section-pick";
import { requireModule } from "@/core/school-context";
import { getStructure, SECTIONS, SECTION_LABELS, type Section } from "@/core/academics";
import { PageHeader, Card, Field, inputCls, btnCls, btnGhostCls } from "@/ui/kit";
import { SubmitButton } from "@/ui/feedback";
import {
  saveScheme, saveSkillScale, addSkillArea, renameSkillArea, deleteSkillArea,
} from "./actions";

const ERR: Record<string, string> = {
  dupname: "Two of them have the same name.",
  noname: "Every test needs a name.",
  scale2: "The rating scale needs at least two labels.",
  hasmarks: "That test already has marks. Tick “Remove it even if marks are already entered” to go on.",
  hasratings: "That area already has children rated in it — tick the confirm box to remove it along with those ratings.",
};

/** ONE home for how each section is assessed: preschool configures the skills
 *  list and its rating scale; primary/JHS configure the named tests + exam
 *  whose weights must land on exactly 100. */
export default async function AssessmentScheme({ params, searchParams }: {
  params: Promise<{ school: string }>;
  searchParams: Promise<{ s?: string; err?: string; t?: string }>;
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
      <PageHeader title="Tests and exams" sub="What each part of the school is marked on." back={{ href: "/settings", label: "School settings" }} />

      {sp.err && (ERR[sp.err] || sp.err === "total") && (
        <div className="mb-4 rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">
          {sp.err === "total"
            ? `The weights must add up to exactly 100 — right now they total ${sp.t}.`
            : ERR[sp.err]}
          <span className="block text-[13px] opacity-80">Nothing was saved — adjust and try again.</span>
        </div>
      )}

      <SectionPick section={section} href={(s) => `?s=${s}`} />

      {skills ? (
        <>
          {/* ── rating scale ── */}
          <Card className="mb-5">
            <h2 className="font-semibold">Rating scale</h2>
            <p className="mt-1 text-[13.5px] text-muted-foreground">
              The steps a child can be rated on, lowest first. The skills grid cycles through these.
            </p>
            <form action={saveSkillScale.bind(null, slug)} className="mt-3">
              <input type="hidden" name="section" value={section} />
              <div className="flex flex-wrap items-center gap-2">
                {scale.map((l, i) => (
                  <input key={i} name="label" defaultValue={l} className={inputCls + " !w-32"} />
                ))}
                <input name="label" placeholder="Add a step…" className={inputCls + " !w-32"} />
              </div>
              <SubmitButton className={btnCls + " mt-3"} pendingText="Saving…">Save scale</SubmitButton>
              <span className="ml-3 text-[13px] text-muted-foreground">Clear a box to remove that step.</span>
            </form>
          </Card>

          {/* ── skill areas ── */}
          <Card>
            <h2 className="font-semibold">Skills assessed</h2>
            <p className="mt-1 text-[13.5px] text-muted-foreground">
              The areas every preschool child is rated on. Rename freely — removing an area
              also removes any ratings already given in it.
            </p>
            <ul className="mt-3 space-y-2">
              {S.skillDomains.map((d) => (
                <li key={d.id}>
                  <form action={renameSkillArea.bind(null, slug, d.id)}
                    className="flex flex-wrap items-center gap-2">
                    <input name="name" defaultValue={d.name} className={inputCls + " !w-56"} />
                    <SubmitButton className={btnGhostCls + " px-2.5 py-1.5 text-[13.5px]"} pendingText="…">Save</SubmitButton>
                    <SubmitButton formAction={deleteSkillArea.bind(null, slug, d.id)}
                      className="rounded-md px-2 py-1.5 text-[13.5px] text-danger hover:bg-danger/10" pendingText="…">
                      Remove
                    </SubmitButton>
                    <label className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
                      <input type="checkbox" name="confirm" /> confirm removal if rated
                    </label>
                  </form>
                </li>
              ))}
            </ul>
            <form action={addSkillArea.bind(null, slug)} className="mt-4 flex items-end gap-2 border-t border-border pt-3">
              <Field label="New skill area">
                <input name="name" required placeholder="e.g. Listening & Attention" className={inputCls + " !w-64"} />
              </Field>
              <SubmitButton className={btnCls} pendingText="Adding…">Add area</SubmitButton>
            </form>
          </Card>
        </>
      ) : (
        /* ── test scheme for primary / jhs ── */
        <Card>
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-[17px] font-semibold">How {SECTION_LABELS[section]} is marked</h2>
            <span className={`shrink-0 text-[14px] font-semibold ${total === 100 ? "text-success" : "text-danger"}`} data-nums="">{total} of 100{total === 100 ? " ✓" : ""}</span>
          </div>
          <p className="mt-1 text-[14.5px] text-muted-foreground">
            Say how much each test counts in the final 100. Teachers can mark a test out of any number; we work out the rest.
          </p>
          <form action={saveScheme.bind(null, slug)} className="mt-4">
            <input type="hidden" name="section" value={section} />
            <div className="grid grid-cols-[1fr_5.5rem] items-center gap-x-3 gap-y-2.5">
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
            <p className="mt-2 text-[13.5px] text-muted-foreground">The exam goes out with the report card. Together they must make exactly 100.</p>
            {comps.some((c) => !c.isExam) && (
              <details className="mt-3">
                <summary className="flex min-h-10 cursor-pointer items-center text-[14.5px] font-medium text-danger">Remove a test</summary>
                <div className="space-y-1 rounded-md bg-danger-soft px-3.5 py-2.5 text-[14.5px]">
                  {comps.filter((c) => !c.isExam).map((c) => <label key={c.id} className="flex min-h-9 items-center gap-2"><input type="checkbox" name={`del_${c.id}`} /> {c.name}</label>)}
                  <label className="flex min-h-9 items-start gap-2 border-t border-danger/20 pt-2"><input type="checkbox" name="confirmDelete" className="mt-1" /> Remove it even if marks are already entered</label>
                </div>
              </details>
            )}
            <SubmitButton className={btnCls + " mt-4 w-full sm:w-auto"} pendingText="Saving…">Save</SubmitButton>
          </form>
        </Card>
      )}
    </div>
  );
}
