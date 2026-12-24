import { eq, inArray } from "drizzle-orm";
import { auth } from "./auth";
import { db } from "@/db";
import { user as userTable } from "@/db/schema";

/** Human-friendly temp password (shown once to the admin who issued it). */
export function tempPassword() {
  const words = ["lion", "eagle", "river", "sunny", "amber", "cedar", "delta", "coral"];
  const w = words[Math.floor(Math.random() * words.length)];
  return `${w}${Math.floor(1000 + Math.random() * 9000)}`;
}

/** The username plugin takes 3 to 30 letters, digits, dots and underscores. */
const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9._]/g, "");

/** A username nobody has. Usernames are one list for the whole platform, but
 *  every school starts at STF0001 and ADM0001, and a parent can have children
 *  in two schools: the first keeps the short one, the next gets the school's
 *  name on the end (staff.stf0001.hope). */
async function freeUsername(wanted: string, slug: string) {
  const base = clean(wanted).slice(0, 30).padEnd(3, "0"), school = clean(slug);
  const short = base.slice(0, 18);
  const tries = [base, `${short}.${school}`.slice(0, 30), ...Array.from({ length: 20 }, (_, i) => `${`${short}.${school}`.slice(0, 27)}${i + 2}`)];
  const taken = new Set((await db.select({ u: userTable.username }).from(userTable).where(inArray(userTable.username, tries))).map((r) => r.u));
  return tries.find((u) => !taken.has(u)) ?? `${short}.${Date.now().toString(36)}`;
}

/** Create a login for a school person. No email → synthetic address + username
 *  sign-in (school-issued logins, doc 10: no self-signup inside a school). */
export async function createSchoolLogin(opts: {
  schoolId: string | null; schoolSlug: string; name: string; role: "admin" | "teacher" | "student" | "parent";
  email?: string | null; username: string; phone?: string | null;
}) {
  const username = await freeUsername(opts.username, opts.schoolSlug);
  const email = opts.email?.trim() || `${username}@${opts.schoolSlug}.schoolspec.local`;
  const [dup] = await db.select({ id: userTable.id }).from(userTable).where(eq(userTable.email, email));
  if (dup) return { error: "That email already has a login" as const };
  const password = tempPassword();
  try {
    await auth.api.signUpEmail({ body: { email, password, name: opts.name, username } });
  } catch (e) {
    // the person's record is already saved: say so instead of losing the page
    console.error("createSchoolLogin", opts.schoolSlug, username, e);
    return { error: "The login could not be made. Try again from their page" as const };
  }
  await db.update(userTable)
    .set({ role: opts.role, schoolId: opts.schoolId, phone: opts.phone ?? null })
    .where(eq(userTable.email, email));
  const [u] = await db.select({ id: userTable.id }).from(userTable).where(eq(userTable.email, email));
  return { userId: u.id, loginAs: opts.email?.trim() || username, password };
}
