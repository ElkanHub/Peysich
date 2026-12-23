import { BillList } from "../../students/[id]/account";
import { billsOf, studentBalance } from "@/modules/fees/engine";
import Link from "next/link";
import { and, eq, desc } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "@/db";
import {
  students, classes, reportCards, terms, academicYears,
  attendanceRecords, subjects, componentScores, assessmentComponents,
  scorePublications, scoreSheets,
} from "@/db/schema";
import { requireSchool, getCurrentTerm } from "@/core/school-context";
import { assertParentOf } from "@/core/portal";
import { ghs } from "@/modules/fees/config";
import { Card, PageHeader, btnCls, btnGhostCls } from "@/ui/kit";

/** Parent child-detail: results, attendance, fees + receipts, reports (doc 10). */
export default async function ChildDetail({ params }: {
  params: Promise<{ school: string; id: string }>;
}) {
  const { school: slug, id } = await params;
  const { school, user } = await requireSchool(slug, ["parent"]);
  if (!(await assertParentOf(school.id, user.id, id)) && user.role !== "platform_admin") notFound();
  const [s] = await db.select().from(students)
    .where(and(eq(students.id, id), eq(students.schoolId, school.id)));
  if (!s) notFound();
  const term = await getCurrentTerm(school.id);
  const [cls] = s.classId ? await db.select().from(classes).where(eq(classes.id, s.classId)) : [null];

  const [att, latestScores, invoices, reports] = await Promise.all([
    term
      ? db.select().from(attendanceRecords).where(and(
          eq(attendanceRecords.studentId, id), eq(attendanceRecords.termId, term.id)))
      : [],
    term
      ? db.select({
          subject: subjects.name, title: assessmentComponents.name,
          weight: assessmentComponents.weight, raw: componentScores.raw,
          absent: componentScores.absent,
          componentId: componentScores.componentId, subjectId: componentScores.subjectId,
          classId: componentScores.classId,
        }).from(componentScores)
          .innerJoin(assessmentComponents, eq(componentScores.componentId, assessmentComponents.id))
          .innerJoin(subjects, eq(componentScores.subjectId, subjects.id))
          // families only see what the school has published
          .innerJoin(scorePublications, and(
            eq(scorePublications.componentId, componentScores.componentId),
            eq(scorePublications.termId, componentScores.termId)))
          .where(and(eq(componentScores.studentId, id), eq(componentScores.termId, term.id)))
          .orderBy(desc(componentScores.updatedAt)).limit(12)
      : [],
    billsOf(school.id, id),
    db.select({ termId: reportCards.termId, name: terms.name, year: academicYears.name })
      .from(reportCards).innerJoin(terms, eq(reportCards.termId, terms.id)).innerJoin(academicYears, eq(academicYears.id, terms.yearId))
      .where(and(eq(reportCards.studentId, id), eq(reportCards.published, true))).orderBy(desc(terms.startsAt)),
  ]);
  const present = att.filter((a) => a.status !== "absent").length;
  const current = term ? invoices.find((i) => i.termId === term.id) : undefined;
  const owing = Math.max(0, await studentBalance(school.id, id)); // every year's account, not one term's bill
  const sheetRows = term && s.classId
    ? await db.select().from(scoreSheets).where(and(
        eq(scoreSheets.termId, term.id), eq(scoreSheets.classId, s.classId)))
    : [];
  const sheetOutOf = new Map(sheetRows.map((sh) => [`${sh.subjectId}:${sh.componentId}`, sh.outOf]));

  return (
    <div className="max-w-2xl space-y-5">
      <PageHeader title={`${s.firstName} ${s.lastName}`} sub={`${cls?.name ?? "—"} · ${s.admissionNo}`} />

      <div className="grid grid-cols-2 gap-4">
        <Card>
          <p className="text-sm text-muted-foreground">Attendance this term</p>
          <p className="mt-1 text-2xl font-semibold">
            {att.length ? `${present}/${att.length} days` : "—"}
          </p>
        </Card>
        <Card>
          <p className="text-sm text-muted-foreground">Report cards</p>
          <div className="mt-1 space-y-1 text-sm">
            {reports.length === 0 && <p className="text-muted-foreground">None published yet</p>}
            {reports.slice(0, 3).map((r) => (
              <Link key={r.termId} href={`/students/${id}/report/${r.termId}`}
                className="block text-primary underline-offset-2 hover:underline">
                {r.name} <span className="text-muted-foreground">{r.year}</span> →
              </Link>
            ))}
            {reports.length > 3 && (
              <details><summary className="min-h-9 cursor-pointer pt-1 text-[14px] text-muted-foreground">{reports.length - 3} earlier</summary>
                {reports.slice(3).map((r) => (
                  <Link key={r.termId} href={`/students/${id}/report/${r.termId}`} className="block py-1 text-primary">{r.name} <span className="text-muted-foreground">{r.year}</span> →</Link>
                ))}
              </details>
            )}
          </div>
        </Card>
      </div>

      <Card>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">Released results {term && `(${term.name})`}</h2>
          {term && latestScores.length > 0 && (
            <Link href={`/students/${id}/performance/${term.id}`}
              className="text-[14px] font-medium text-primary">Full record →</Link>
          )}
        </div>
        {latestScores.length === 0
          ? <p className="mt-2 text-sm text-muted-foreground">Nothing released yet — results appear here as the school publishes each test.</p>
          : (
            <ul className="mt-2 space-y-1 text-sm">
              {latestScores.map((r, i) => {
                const outOf = sheetOutOf.get(`${r.subjectId}:${r.componentId}`) ?? 100;
                const conv = Math.round((r.raw / outOf) * r.weight * 10) / 10;
                return (
                  <li key={i} className="flex justify-between">
                    <span>{r.subject} · {r.title}</span>
                    <span className="font-medium" data-nums="">
                      {r.absent ? <span className="text-muted-foreground" title="Did not write">–</span> : `${conv}/${r.weight}`}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
      </Card>

      <Card>
        <h2 className="font-semibold">Fees</h2>
        {(current || owing > 0) && (
          <p className={`mt-1 text-[24px] font-bold ${owing ? "text-danger" : "text-success"}`} data-nums="">
            {owing ? `${ghs(owing)} to pay` : "Cleared ✓"}
            <span className="ml-2 text-[13px] font-medium text-muted-foreground">{owing ? "all terms" : term?.name}</span>
          </p>
        )}
        {/* parents pay the school directly (MoMo to the school's number, or cash at
            the office) and the office records it — no parent money passes through
            SchoolSpec, so "How to pay" is the whole path */}
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href={`/fees?child=${id}`} className={(owing > 0 ? btnCls : btnGhostCls) + " h-11 text-[14.5px]"}>
            {owing > 0 ? "How to pay" : "Bills and receipts"}
          </Link>
        </div>
      </Card>
      <BillList bills={invoices} href={(b) => `/fees?child=${id}&t=${b.termId}`} />
    </div>
  );
}
