import { eq, and } from "drizzle-orm";
import { db } from "@/db";
import { routes, routeStudents, students } from "@/db/schema";
import { requireModule } from "@/core/school-context";
import { addRoute, assignToRoute } from "./actions";
import { childNames } from "@/core/find-child";
import { Fold } from "@/ui/person";
import { Card, Empty, Field, PageHeader, inputCls, btnCls, btnGhostCls } from "@/ui/kit";
import { SubmitButton } from "@/ui/feedback";

export default async function Transport({ params }: { params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const { school } = await requireModule(slug, "transport", ["admin"]);
  const [rts, assigned] = await Promise.all([
    db.select().from(routes).where(eq(routes.schoolId, school.id)),
    db.select({
      routeId: routeStudents.routeId, firstName: students.firstName, lastName: students.lastName,
    }).from(routeStudents)
      .innerJoin(students, eq(routeStudents.studentId, students.id))
      .where(and(eq(routeStudents.schoolId, school.id), eq(students.status, "active"))),
  ]);

  const names = await childNames(school.id);

  return (
    <div className="max-w-3xl">
      <PageHeader title="Transport" sub="Bus routes, drivers and who rides." />
      {rts.length > 0 ? (
        <div className="rounded-lg bg-card px-4 shadow-[var(--shadow-sm)]">
          {rts.map((r) => {
            const kids = assigned.filter((a) => a.routeId === r.id);
            return (
              <Fold key={r.id} title={r.name} hint={`${kids.length} ${kids.length === 1 ? "child" : "children"}${r.driverName ? ` · ${r.driverName}` : " · no driver yet"}`}>
                {r.driverPhone && <p className="mb-3"><a href={`tel:${r.driverPhone.replace(/\s/g, "")}`} className={btnGhostCls}>Call {r.driverName ?? "the driver"}, {r.driverPhone}</a></p>}
                {kids.length > 0 && <p className="mb-3 text-[15px]">{kids.map((k) => `${k.firstName} ${k.lastName}`).sort().join(", ")}</p>}
                <form action={assignToRoute.bind(null, slug, r.id)} className="flex items-end gap-2">
                  <div className="min-w-0 flex-1 sm:max-w-80"><Field label="Add a child"><input name="child" list="children" required autoComplete="off" placeholder="Type the child's name" className={inputCls} /></Field></div>
                  <SubmitButton className={btnCls} pendingText="Adding…">Add</SubmitButton>
                </form>
              </Fold>
            );
          })}
        </div>
      ) : <Empty art="empty-students" title="No bus routes yet" hint="Add a route and its driver, then put the children who ride on it. Only they are billed for the bus." />}
      <Card className="mt-5">
        <h2 className="text-[16px] font-semibold">Add a route</h2>
        <form action={addRoute.bind(null, slug)} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[2fr_1fr_1fr_auto] sm:items-end">
          <Field label="Where it goes"><input name="name" placeholder="Adenta and Madina" required className={inputCls} /></Field>
          <Field label="Driver" optional><input name="driverName" className={inputCls} /></Field>
          <Field label="Driver's phone" optional><input name="driverPhone" type="tel" className={inputCls} /></Field>
          <SubmitButton className={btnCls} pendingText="Adding…">Add route</SubmitButton>
        </form>
      </Card>
      <datalist id="children">{names.map((n) => <option key={n} value={n} />)}</datalist>
    </div>
  );
}
