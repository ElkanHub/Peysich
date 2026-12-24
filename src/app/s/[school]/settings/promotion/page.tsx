import { yearEndOf } from "@/core/year-end";
import { nextYearDates, nextYearName } from "@/core/year";
import { listTerms } from "@/core/terms";
import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { levels, classes, students } from "@/db/schema";
import { requireSchool } from "@/core/school-context";
import { Card, Empty, Field, PageHeader, inputCls, btnCls, btnGhostCls } from "@/ui/kit";
import { runPromotion } from "../promotion-actions";
import { ConfirmButton } from "@/ui/confirm";

/** YEAR-END PROMOTION — mirrors what actually happens on the ground:
 *  each class is sent somewhere (next class, graduate, or stay), and the
 *  students who are repeating are ticked out of the list. One submit. */
export default async function Promotion({ params }: { params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const { school } = await requireSchool(slug, ["admin"]);
  const end = await yearEndOf(school.id);
  if (!end.ok) return (
    <div className="max-w-2xl">
      <PageHeader title="Close the year" sub="Moves every class up and sets the next year's dates" />
      <Empty state="waiting" title="Not yet" hint={end.why}
        action={<Link href={end.go === "settings" ? "/settings?s=calendar" : "/"} className={btnCls}>{end.go === "settings" ? "Set the dates" : "Go to Home"}</Link>} />
    </div>
  );
  const suggested = nextYearDates((await listTerms(school.id)).filter((t) => t.yearId === end.year.id));
  const [lvs, cls, roster] = await Promise.all([
    db.select().from(levels).where(eq(levels.schoolId, school.id)).orderBy(levels.sortOrder),
    db.select().from(classes).where(eq(classes.schoolId, school.id)),
    db.select({
      id: students.id, firstName: students.firstName, lastName: students.lastName,
      admissionNo: students.admissionNo, classId: students.classId,
    }).from(students)
      .where(and(eq(students.schoolId, school.id), eq(students.status, "active")))
      .orderBy(students.lastName, students.firstName),
  ]);
  const levelOrder = new Map(lvs.map((l, i) => [l.id, i]));
  const ordered = [...cls].sort((a, b) =>
    (levelOrder.get(a.levelId) ?? 99) - (levelOrder.get(b.levelId) ?? 99) || a.name.localeCompare(b.name));
  const byClass = new Map<string, typeof roster>();
  for (const s of roster) {
    if (!s.classId) continue;
    if (!byClass.has(s.classId)) byClass.set(s.classId, []);
    byClass.get(s.classId)!.push(s);
  }
  // recommended destination: first class of the NEXT level; top level graduates
  const defaultTarget = (c: typeof cls[number]) => {
    const idx = levelOrder.get(c.levelId) ?? -1;
    const nextLevel = lvs[idx + 1];
    if (!nextLevel) return "graduate";
    return cls.find((x) => x.levelId === nextLevel.id)?.id ?? "stay";
  };
  const yearLabel = end.next?.name ?? nextYearName(end.year.name, end.year.startsAt);
  const placed = roster.filter((s) => s.classId).length;
  const leavers = ordered.filter((c) => defaultTarget(c) === "graduate")
    .reduce((n, c) => n + (byClass.get(c.id)?.length ?? 0), 0);
  const topName = ordered.find((c) => defaultTarget(c) === "graduate")
    ? (lvs.at(-1)?.name ?? "top-level") : "top-level";

  return (
    <div className="max-w-3xl">
      <PageHeader title="Close the year"
        sub="Every class already has its next class filled in. Tick only the children who are repeating, and give next year its dates." />
      <form action={runPromotion.bind(null, slug)} className="space-y-4">
        <Card>
          <div className="flex flex-wrap items-end justify-between gap-3">
            {end.next ? <p className="text-[17px] font-semibold">{end.year.name} → {end.next.name}</p> : (
              <Field label="New academic year">
                <input name="yearName" defaultValue={yearLabel} className={inputCls + " !w-44"} />
              </Field>
            )}
            <p className="max-w-sm text-[14px] text-muted-foreground">
              Go closes this year into Archives, moves every class up, keeps ticked children back as
              <em> repeating</em>, and the top level leaves the school as past students.
              Children who are leaving should be exited from their Student File first.
            </p>
          </div>
          {!end.next && (
            <div className="mt-4 grid gap-3 border-t border-border pt-4 sm:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="rounded-lg border border-border p-3">
                  <p className="mb-2 text-sm font-medium">Term {i + 1}</p>
                  <Field label="First day"><input name={`t${i + 1}s`} type="date" defaultValue={suggested[i]?.startsAt} required className={inputCls} /></Field>
                  <div className="mt-2"><Field label="Last day"><input name={`t${i + 1}e`} type="date" defaultValue={suggested[i]?.endsAt} required className={inputCls} /></Field></div>
                </div>
              ))}
              <p className="text-[13px] text-muted-foreground sm:col-span-3">Suggested from this year&apos;s dates. Change them when GES publishes the calendar; they can also be changed later in School settings.</p>
            </div>
          )}
        </Card>

        {ordered.map((c) => {
          const kids = byClass.get(c.id) ?? [];
          return (
            <Card key={c.id}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-semibold">{c.name}</p>
                  <p className="text-[13px] text-muted-foreground">{kids.length} students</p>
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <span className="text-muted-foreground">moves to</span>
                  <select name={`target_${c.id}`} defaultValue={defaultTarget(c)}
                    className="rounded-md border border-border px-2 py-1.5 text-sm">
                    {cls.filter((x) => x.id !== c.id).map((x) =>
                      <option key={x.id} value={x.id}>{x.name}</option>)}
                    <option value="graduate">Leaves the school (past student)</option>
                    <option value="stay">No change (stay in {c.name})</option>
                  </select>
                </label>
              </div>
              {kids.length > 0 && (
                <details className="mt-3 border-t border-border pt-3">
                  <summary className="cursor-pointer text-[14px] font-medium text-primary">
                    Select students repeating in {c.name}
                  </summary>
                  <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                    {kids.map((s) => (
                      <label key={s.id} className="flex items-center gap-2 text-sm">
                        <input type="checkbox" name={`repeat_${s.id}`} />
                        {s.lastName}, {s.firstName}
                        <span className="font-mono text-[12px] text-muted-foreground">{s.admissionNo}</span>
                      </label>
                    ))}
                  </div>
                </details>
              )}
            </Card>
          );
        })}

        <div className="flex items-center justify-between">
          <Link href="/settings" className={btnGhostCls}>Keep everything as it is</Link>
          <ConfirmButton className={btnCls + " h-11 bg-danger px-6 text-[15px]"} danger confirmLabel="Go"
            title={`Close the year, move ${placed} children up one class and set up ${yearLabel}?`}
            body={`${leavers} ${topName} leavers become past students. Ticked children repeat their class. ${yearLabel}'s Term 1 opens on its first day.`}>
            Close the year
          </ConfirmButton>
        </div>
      </form>
    </div>
  );
}
