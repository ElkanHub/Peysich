import { cache } from "react";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { schools } from "@/db/schema";
import { realToday } from "./calendar";

/** What day it is FOR A SCHOOL. Every school lives on the real date, except a
 *  test school (schools.is_test) whose admin has set a test date
 *  (settings.testDate) to see how the app behaves mid-term, in exam week,
 *  after the term ends… Anything that asks "what is today" about a school
 *  asks here. Timestamps of what was done (paid at, sent at) stay real. */
type HasClock = { isTest?: boolean; settings: unknown };
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function testDateOf(school: HasClock): string | null {
  const d = (school.settings as { testDate?: unknown } | null)?.testDate;
  return school.isTest && typeof d === "string" && ISO.test(d) ? d : null;
}

export const schoolToday = (school: HasClock) => testDateOf(school) ?? realToday();

/** The same moment as a Date: the school's day at the real time of day. */
export const schoolNow = (school: HasClock) =>
  new Date(`${schoolToday(school)}T${new Date().toISOString().slice(11)}`);

/** For code that only holds the school's id. */
const clockRow = cache(async (schoolId: string) => {
  const [s] = await db.select({ isTest: schools.isTest, settings: schools.settings }).from(schools).where(eq(schools.id, schoolId));
  return s ?? { isTest: false, settings: {} };
});
export const schoolTodayById = async (schoolId: string) => schoolToday(await clockRow(schoolId));

/** May this school's messages leave the app? A test school's parents carry
 *  made-up phone numbers that may belong to strangers, so its SMS and email go
 *  only to the numbers and addresses its admin listed (settings.testContacts);
 *  while a test date is on, nothing leaves at all. `null` = no limit. */
export async function outsideLimit(schoolId: string): Promise<{ allow: Set<string>; silent: boolean } | null> {
  const s = await clockRow(schoolId);
  if (!s.isTest) return null;
  const list = (s.settings as { testContacts?: unknown }).testContacts;
  return {
    silent: !!testDateOf(s),
    allow: new Set((Array.isArray(list) ? list : []).map((x) => normContact(String(x)))),
  };
}

/** 0241234567, +233241234567 and 233 24 123 4567 are the same phone. */
export const normContact = (x: string) => {
  if (x.includes("@")) return x.trim().toLowerCase();
  const d = x.replace(/\D/g, "");
  return d.startsWith("233") && d.length === 12 ? `0${d.slice(3)}` : d;
};
