import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { schools } from "@/db/schema";
import { getAdminGrants } from "@/core/access";
import { getStructure } from "@/core/academics";
import { getSession } from "@/core/session";
import { getWorkingTerm } from "@/core/terms";
import { getEnabledModules } from "@/core/entitlements";
import { avgOf, owes } from "@/modules/analytics/math";
import { beforeFor, termFactsOf, within } from "@/modules/analytics/facts";

export const runtime = "nodejs";

/** A cell for Excel: quoted when it must be, and never read as a formula. */
const cell = (v: string | number | null) => {
  let s = String(v ?? "");
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** The children behind the numbers on the screen, one row each: the same term
 *  and the same class or part of the school. Admins with Analytics only. */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const user = session.user as { id: string; role: string; schoolId?: string | null };
  if (user.role !== "admin" || !user.schoolId) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const [school] = await db.select().from(schools).where(eq(schools.id, user.schoolId));
  if (!school) return NextResponse.json({ error: "No school" }, { status: 404 });
  const g = await getAdminGrants(school.id, user.id);
  if (g && !g.tabs.has("analytics")) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  if (!(await getEnabledModules(school.id)).has("analytics")) return NextResponse.json({ error: "Not in your plan" }, { status: 403 });

  const q = req.nextUrl.searchParams, t = q.get("t") || (await getWorkingTerm(school.id))?.id;
  const all = t ? await termFactsOf(school.id, t) : null; // only this school's terms are ever found
  if (!all) return NextResponse.json({ error: "No such term" }, { status: 404 });
  const [S, before] = await Promise.all([getStructure(school.id), all.before ? termFactsOf(school.id, all.before.id) : null]);
  const scope = q.get("c") ?? "", f = within(all, scope), old = new Map((before ? beforeFor(before, f, scope) : null)?.kids.map((k) => [k.id, avgOf(k)]) ?? []);
  const cls = new Map(f.classes.map((c) => [c.id, c.name])), order = new Map(f.classes.map((c, i) => [c.id, i]));
  const subs = [...new Set(f.kids.flatMap((k) => [...k.marks.keys()]))].sort((a, b) => (S.subjectById.get(a)?.name ?? "").localeCompare(S.subjectById.get(b)?.name ?? ""));
  const money = (p: number) => (p / 100).toFixed(2), r = (v: number | null | undefined) => (v === null || v === undefined ? null : Math.round(v));
  const rows: (string | number | null)[][] = [
    ["Child", "Class", "Girl or boy", "Days marked", "Days absent", "Days late", "Average %", "Average last term %", ...subs.map((s) => S.subjectById.get(s)?.name ?? ""), "Bill (GHS)", "Paid (GHS)", "Owes (GHS)", "Of the bill, from earlier terms (GHS)"],
    ...[...f.kids].sort((a, b) => order.get(a.classId)! - order.get(b.classId)! || a.name.localeCompare(b.name)).map((k) => [k.name, cls.get(k.classId) ?? "", k.sex === "female" ? "Girl" : "Boy", k.days, k.absent, k.late, r(avgOf(k)), r(old.get(k.id)),
      ...subs.map((s) => r(k.marks.get(s))), ...(k.billed === null ? [null, null, null, null] : [money(k.billed), money(k.paid), money(owes(k)), money(k.brought)])]),
  ];
  const name = `${f.term.name} ${f.term.year.name}`.replace(/[^\w]+/g, "-");
  // the first three bytes tell Excel the names are UTF-8
  return new NextResponse("\uFEFF" + rows.map((x) => x.map(cell).join(",")).join("\r\n"), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="children-${name}.csv"`, "Cache-Control": "private, no-store" } });
}
