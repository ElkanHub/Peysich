import Link from "next/link";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { students } from "@/db/schema";
import { requireModule, getCurrentTerm } from "@/core/school-context";
import { getStructure } from "@/core/academics";
import { getPlan, scoreSheetStatus } from "@/core/term-plan";
import { Card, Empty, PageHeader, RowList, SectionHead, btnCls, btnGhostCls } from "@/ui/kit";
import { SubmitButton } from "@/ui/feedback";
import { fmtDate } from "@/lib/day";
import { cn } from "@/lib/utils";
import { remindScoreTeacher } from "../remind";

/** The end-of-term chase list: which exam sheets are not finished, whose they
 *  are, and a reminder beside each. The whole-school grid sits under it. */
export default async function MissingScores({ params }: { params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const { school } = await requireModule(slug, "assessment", ["admin"]);
  const term = await getCurrentTerm(school.id);
  if (!term) return (
    <div><PageHeader title="Scores still missing" back={{ href: "/assessment", label: "Scores" }} />
      <Empty state="welcome" title="Set your term dates first" hint="Scores belong to a term." action={<Link href="/settings?s=calendar" className={btnCls}>Set the dates</Link>} /></div>
  );
  const [S, rosters, { sheets, missing, have }, plan] = await Promise.all([
    getStructure(school.id),
    db.select({ classId: students.classId, n: sql<number>`count(*)` }).from(students)
      .where(and(eq(students.schoolId, school.id), eq(students.status, "active"))).groupBy(students.classId),
    scoreSheetStatus(school.id, term.id), getPlan(term.id),
  ]);
  const rosterN = new Map(rosters.map((r) => [r.classId, Number(r.n)]));
  const due = plan.find((p) => p.kind === "scores_due")?.startsOn;
  const order = (id: string) => S.levelById.get(S.classById.get(id)?.levelId ?? "")?.sortOrder ?? 0;
  const isSheet = new Set(sheets.map((x) => `${x.classId}:${x.subjectId}`));
  const cls = [...new Set(sheets.map((x) => x.classId))].sort((a, b) => order(a) - order(b));
  const subs = [...new Set(sheets.map((x) => x.subjectId))].map((id) => S.subjectById.get(id)!).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  const waiting = cls.map((id) => ({ id, name: S.classById.get(id)?.name ?? "", sheets: missing.filter((m) => m.classId === id) })).filter((c) => c.sheets.length);

  return (
    <div>
      <PageHeader title="Scores still missing" back={{ href: "/assessment", label: "Scores" }}
        sub={missing.length ? `${sheets.length - missing.length} of ${sheets.length} exam sheets are in${due ? `. Due ${fmtDate(due, { weekday: true })}` : ""}.` : undefined} />
      {missing.length === 0 ? (
        <Empty state="saved" title="Every exam sheet is in" hint="You can send the report cards now." action={<Link href="/reports" className={btnCls}>Go to report cards</Link>} />
      ) : waiting.map((c) => (
        <section key={c.id} className="mb-5">
          <SectionHead title={c.name} sub={`${c.sheets.length} missing`} className="mt-0" />
          <RowList>
            {c.sheets.map((m) => {
              const t = S.staffById.get(S.teacherFor(m.classId, m.subjectId) ?? "");
              const n = have.get(`${m.classId}:${m.subjectId}`) ?? 0;
              return (
                <div key={m.subjectId} className="flex min-h-[60px] items-center gap-3 px-4 py-2.5">
                  <Link href={`/assessment/${m.classId}/${m.subjectId}`} className="min-w-0 flex-1">
                    <span className="block truncate text-[15.5px] font-semibold leading-tight">{S.subjectById.get(m.subjectId)?.name}</span>
                    <span className="mt-0.5 block truncate text-[13.5px] text-muted-foreground" data-nums="">{t?.name ?? "No teacher yet"} · {n ? `${n} of ${rosterN.get(m.classId) ?? 0} entered` : "not started"}</span>
                  </Link>
                  {t ? (
                    <form action={remindScoreTeacher.bind(null, slug, "/assessment/matrix")}>
                      <input type="hidden" name="classId" value={m.classId} /><input type="hidden" name="subjectId" value={m.subjectId} />
                      <SubmitButton className={btnGhostCls} pendingText="Sending…">Remind</SubmitButton>
                    </form>
                  ) : <Link href="/staff/allocations" className={btnGhostCls}>Choose one</Link>}
                </div>
              );
            })}
          </RowList>
        </section>
      ))}

      {cls.length > 0 && (
        <details className="group mt-6">
          <summary className="flex min-h-11 cursor-pointer items-center text-[15px] font-medium text-primary">See every class and subject</summary>
          <Card className="mt-2 overflow-x-auto p-0">
            <table className="text-[13px]" data-nums="">
              <thead><tr>
                <th className="sticky left-0 z-10 bg-card px-3 py-2 text-left font-medium">Class</th>
                {subs.map((s) => <th key={s.id} className="px-1.5 py-2 font-medium">{s.name}</th>)}
              </tr></thead>
              <tbody>
                {cls.map((id) => {
                  const total = rosterN.get(id) ?? 0;
                  return (
                    <tr key={id} className="border-t border-border">
                      <td className="sticky left-0 z-10 whitespace-nowrap bg-card px-3 py-1.5 font-medium">{S.classById.get(id)?.name}</td>
                      {subs.map((s) => {
                        if (!isSheet.has(`${id}:${s.id}`)) return <td key={s.id} />;
                        const n = have.get(`${id}:${s.id}`) ?? 0;
                        return (
                          <td key={s.id} className="px-1.5 py-1 text-center">
                            <Link href={`/assessment/${id}/${s.id}`} className={cn("inline-block min-w-14 rounded px-1 py-1.5",
                              total && n >= total ? "bg-success-soft text-success" : n > 0 ? "bg-warning-soft text-warning" : "bg-danger-soft text-danger")}>{n}/{total}</Link>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        </details>
      )}
    </div>
  );
}
