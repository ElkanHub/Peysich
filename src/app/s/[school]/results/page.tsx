import { and, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { assessmentComponents, reportCards, scorePublications } from "@/db/schema";
import { requireSchool } from "@/core/school-context";
import { getStructure } from "@/core/academics";
import { classDuring } from "@/core/placement";
import { getStudentSelf } from "@/core/portal";
import { listTerms } from "@/core/terms";
import { Empty, PageHeader, Row, RowList } from "@/ui/kit";

/** A student's own results: every report card and released test, newest term first. */
export default async function Results({ params }: { params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const { school, user } = await requireSchool(slug);
  if (user.role !== "student") redirect(user.role === "parent" ? "/" : "/reports");
  const me = await getStudentSelf(school.id, user.id);
  if (!me) redirect("/");
  const [terms, cards, tests, S] = await Promise.all([
    listTerms(school.id),
    db.select({ termId: reportCards.termId }).from(reportCards).where(and(eq(reportCards.studentId, me.id), eq(reportCards.published, true))),
    db.select({ termId: scorePublications.termId, name: assessmentComponents.name, section: assessmentComponents.section }).from(scorePublications)
      .innerJoin(assessmentComponents, eq(scorePublications.componentId, assessmentComponents.id))
      .where(eq(scorePublications.schoolId, school.id)).orderBy(desc(scorePublications.publishedAt)),
    getStructure(school.id),
  ]);
  const withCard = new Set(cards.map((c) => c.termId));
  const rows = (await Promise.all(terms.filter((t) => t.state !== "upcoming").map(async (t) => {
    const cls = S.classById.get((await classDuring(school.id, me.id, t)) ?? "");
    const section = cls ? S.sectionOfClass(cls) : null;
    return { t, cls: cls?.name, tests: tests.filter((x) => x.termId === t.id && x.section === section).map((x) => x.name) };
  }))).filter((r) => withCard.has(r.t.id) || r.tests.length > 0);

  return (
    <div className="max-w-2xl">
      <PageHeader title="My results" sub="Report cards and tests your school has sent" />
      {rows.length === 0 ? (
        <Empty state="empty-inbox" title="No results yet" hint="When your school sends a test or a report card, it shows up here." />
      ) : (
        <RowList>
          {rows.map(({ t, cls, tests: names }) => (
            <Row key={t.id} href={withCard.has(t.id) ? `/students/${me.id}/report/${t.id}` : `/students/${me.id}/performance/${t.id}`}
              title={`${t.name}, ${t.year.name}`} sub={[cls, withCard.has(t.id) ? "Report card" : names.join(", ")].filter(Boolean).join(" · ")} />
          ))}
        </RowList>
      )}
    </div>
  );
}
