"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireModule } from "@/core/school-context";
import { savePlan } from "@/core/term-plan";
import { PLAN_KINDS, PLAN_WORDS, planProblem, type PlanDate } from "@/core/term-phase";
import { listTerms } from "@/core/terms";
import { withFlash } from "@/lib/flash";

/** Save the key dates of one term. An empty first day means "we do not have this". */
export async function saveTermPlan(slug: string, termId: string, f: FormData) {
  const { school } = await requireModule(slug, "comms", ["admin"]);
  const back = `/calendar/plan?t=${termId}`;
  const t = (await listTerms(school.id)).find((x) => x.id === termId);
  if (!t || t.state === "closed") return redirect(withFlash("/calendar/plan", "That term is closed. Its plan is kept as it ran.", { error: true }));
  const iso = (x: FormDataEntryValue | null) => /^\d{4}-\d{2}-\d{2}$/.test(String(x ?? "")) ? String(x) : "";
  const plan: PlanDate[] = PLAN_KINDS.flatMap((kind) => {
    const a = iso(f.get(`${kind}_from`)), b = iso(f.get(`${kind}_to`));
    return a ? [{ kind, startsOn: a, endsOn: PLAN_WORDS[kind].range && b ? b : a }] : [];
  });
  const bad = planProblem(t, plan);
  if (bad) redirect(withFlash(back, bad, { error: true }));
  await savePlan(school.id, termId, plan);
  revalidatePath("/", "layout");
  redirect(withFlash(back, plan.length ? `${t.name} is planned. It is on everyone's calendar and Home now follows it.` : `${t.name} has no key dates now.`));
}
