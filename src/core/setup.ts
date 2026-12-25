import { cache } from "react";
import { sql } from "drizzle-orm";
import { db } from "@/db";

export type SetupStep = {
  key: string; label: string;
  /** why this one, and what it unlocks: one line */
  why: string; go: string; href: string; done: boolean;
  /** a second way to do it */
  or?: { label: string; href: string };
  /** the school cannot run a day without it */
  must?: boolean;
};

/** Setting a school up, in the order that works: each step needs the one before
 *  it. Every tick is read from what exists, never from what was clicked. */
export const setupOf = cache(async (school: { id: string; installation: string; branding: { primaryColor?: string; logoUrl?: string }; settings: unknown }, hasFees: boolean) => {
  const [r] = await db.execute<Record<"terms" | "classes" | "teachers" | "children" | "fees", boolean>>(sql`select
    exists(select 1 from terms where school_id = ${school.id}) as terms,
    exists(select 1 from classes where school_id = ${school.id}) as classes,
    exists(select 1 from staff where school_id = ${school.id}) as teachers,
    exists(select 1 from students where school_id = ${school.id}) as children,
    exists(select 1 from fee_items where school_id = ${school.id}) as fees`) as unknown as Record<string, boolean>[];
  const sign = (school.settings as { docSign?: { headSigKey?: string; adminSigKey?: string } } | null)?.docSign ?? {};
  const all = school.installation === "done"; // installed and trained by SchoolSpec: we did these
  const steps: SetupStep[] = [
    { key: "terms", label: "Set your term dates", why: "Registers, scores and bills all follow the term. Give the first and last day of the year and we make the three terms.", go: "Set the dates", href: "/settings?s=calendar&open=year", done: r.terms, must: true },
    { key: "classes", label: "Choose your classes", why: "Tick what you have, from Creche to JHS 3. The subjects are added for you.", go: "Choose classes", href: "/settings?s=classes&open=levels", done: r.classes, must: true },
    { key: "teachers", label: "Add your teachers", why: "A name and a phone number is enough. Each teacher then marks their own class from their phone.", go: "Add a teacher", href: "/staff?open=new", done: r.teachers },
    { key: "children", label: "Add the children", why: "Bring the whole school in from an Excel sheet, or add one child at a time.", go: "Import from Excel", href: "/students/import", or: { label: "Add one child", href: "/students?open=new" }, done: r.children, must: true },
    ...(hasFees ? [{ key: "fees", label: "Enter this term's fees", why: "One amount for each class. Then every child's bill is one tap.", go: "Enter the fees", href: "/fees/setup", done: r.fees }] : []),
    { key: "look", label: "Add your crest and colour", why: "They go on every report card, bill and receipt.", go: "Add them", href: "/settings?s=identity", done: !!(school.branding.primaryColor || school.branding.logoUrl) },
    { key: "signature", label: "Add the head teacher's signature", why: "Report cards and letters go out signed.", go: "Add it", href: "/settings?s=signatures", done: !!(sign.headSigKey || sign.adminSigKey) },
  ].map((s) => ({ ...s, done: s.done || all }));
  return { steps, done: steps.filter((s) => s.done).length, next: steps.find((s) => !s.done) ?? null, /** not yet able to run a school day */ fresh: steps.some((s) => s.must && !s.done) };
});
