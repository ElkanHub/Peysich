"use server";
import { eq } from "drizzle-orm";
import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { schools } from "@/db/schema";
import { normContact } from "@/core/clock";
import { requireSchool } from "@/core/school-context";
import { moveClock } from "@/core/test-clock";
import { fmtKey } from "@/core/term-phase";
import { listTerms } from "@/core/terms";
import { withFlash } from "@/lib/flash";

async function gate(slug: string) {
  const { school } = await requireSchool(slug, ["admin"]);
  // read fresh: the cached school may be a moment behind the last change
  const [row] = await db.select().from(schools).where(eq(schools.id, school.id));
  if (!row?.isTest) redirect(withFlash("/settings?s=test-date", "Only a test school can have a test date.", { error: true }));
  return row;
}

/** Stand the whole school on another day, or bring it back to today. */
export async function setTestDate(slug: string, f: FormData) {
  const school = await gate(slug);
  const date = String(f.get("date") ?? "");
  const leaveOpen = String(f.get("leaveOpen") ?? "") || undefined;
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) redirect(withFlash("/settings?s=test-date", "Choose a date.", { error: true }));
  const all = await listTerms(school.id);
  if (date && (!all.length || date < all[all.length - 1].startsAt)) redirect(withFlash("/settings?s=test-date", "That is before the school's first term.", { error: true }));
  await moveClock(school, date || null, all.some((t) => t.id === leaveOpen) ? leaveOpen : undefined);
  updateTag(`school:${slug}`);
  revalidatePath("/", "layout");
  redirect(withFlash("/", date ? `The app now thinks it is ${fmtKey(date)}. Nothing is sent outside it.` : "Back on today's date."));
}

/** The phones and emails a test school may really write to. */
export async function saveTestContacts(slug: string, f: FormData) {
  const school = await gate(slug);
  const list = [...new Set(String(f.get("contacts") ?? "").split(/[,;\n]+/).map(normContact)
    .filter((x) => x.includes("@") || /^0\d{9}$/.test(x)))].slice(0, 10);
  await db.update(schools).set({ settings: { ...(school.settings as Record<string, unknown>), testContacts: list } }).where(eq(schools.id, school.id));
  updateTag(`school:${slug}`);
  revalidatePath("/settings");
  redirect(withFlash("/settings?s=test-date", list.length ? `Test messages go only to ${list.join(", ")}.` : "No SMS or email leaves this test school."));
}
