import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { schools } from "@/db/schema";
import { getSettings } from "@/messaging/settings";

/** Which money is real. Two rules, nothing is ever deleted:
 *  1. A test school (schools.is_test — St. Mary's) never counts in the
 *     console's numbers, whatever it pays or spends.
 *  2. Before "Go live" (Console → Settings, setting money_live_since) every
 *     payment was test money. Once it is set, only money recorded from that
 *     moment counts — revenue, subscriptions, SMS sales, fees processed and
 *     every real school's SMS balance. Earlier rows stay, shown as test. */
export type MoneyScope = { liveSince: Date | null; testIds: Set<string> };

export async function moneyScope(): Promise<MoneyScope> {
  const [s, tests] = await Promise.all([
    getSettings(), db.select({ id: schools.id }).from(schools).where(eq(schools.isTest, true)),
  ]);
  const t = s.money_live_since ? new Date(s.money_live_since) : null;
  return { liveSince: t && !Number.isNaN(+t) ? t : null, testIds: new Set(tests.map((x) => x.id)) };
}

/** Does a payment, charge or sale of this school at this time count? */
export const isReal = (scope: MoneyScope, schoolId: string | null | undefined, at: Date) =>
  !!schoolId && !scope.testIds.has(schoolId) && (!scope.liveSince || at >= scope.liveSince);

/** Does a school count in totals at all? */
export const isRealSchool = (scope: MoneyScope, schoolId: string) => !scope.testIds.has(schoolId);

/** SQL: `col` is on or after go-live (always true before go-live). */
export const sinceLive = (scope: MoneyScope, col: unknown) =>
  scope.liveSince ? sql`${col} >= ${scope.liveSince.toISOString()}` : sql`true`;

/** SQL: the school is not a test school (rows with no school — SchoolSpec's
 *  own messages — count). */
export const notTestSchool = (col: unknown) =>
  sql`(${col} is null or ${col} not in (select id from schools where is_test))`;
