import { eq, and } from "drizzle-orm";
import { db } from "@/db";
import { routes, routeStudents, students } from "@/db/schema";
import { requireModule } from "@/core/school-context";
import { addRoute, assignToRoute } from "./actions";
import { childNames } from "@/core/find-child";
import { Sheet, SheetForm } from "@/ui/sheet";
import { Empty, Field, PageHeader, RowList, inputCls, btnGhostCls } from "@/ui/kit";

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
      <PageHeader title="Transport" sub="Bus routes, drivers and who rides." action={
        <Sheet id="new" label="Add a route" title="Add a bus route">
          <SheetForm action={addRoute.bind(null, slug)} save="Add route" pending="Adding…">
            <Field label="Where it goes"><input name="name" placeholder="Adenta and Madina" required className={inputCls} /></Field>
            <Field label="Driver" optional><input name="driverName" className={inputCls} /></Field>
            <Field label="Driver's phone" optional><input name="driverPhone" type="tel" className={inputCls} /></Field>
          </SheetForm>
        </Sheet>
      } />
      {rts.length > 0 ? (
        <RowList>
          {rts.map((r) => {
            const kids = assigned.filter((a) => a.routeId === r.id);
            return (
              <Sheet key={r.id} id={`route-${r.id}`} look="row" rowTitle={r.name} rowSub={r.driverName ?? "No driver yet"} rowEnd={<span className="text-muted-foreground">{kids.length} {kids.length === 1 ? "child" : "children"}</span>}
                title={r.name} sub={`${kids.length} ${kids.length === 1 ? "child rides" : "children ride"} on it`}>
                {r.driverPhone && <p><a href={`tel:${r.driverPhone.replace(/\s/g, "")}`} className={btnGhostCls}>Call {r.driverName ?? "the driver"}, {r.driverPhone}</a></p>}
                {kids.length > 0 && <ul className="divide-y divide-border rounded-lg border border-border">{kids.map((k) => `${k.firstName} ${k.lastName}`).sort().map((n, i) => <li key={i} className="px-3.5 py-2.5 text-[15px]">{n}</li>)}</ul>}
                <SheetForm action={assignToRoute.bind(null, slug, r.id)} save="Add child" pending="Adding…">
                  <Field label="Put a child on this route"><input name="child" list="children" required autoComplete="off" placeholder="Type the child's name" className={inputCls} /></Field>
                </SheetForm>
              </Sheet>
            );
          })}
        </RowList>
      ) : <Empty art="empty-students" title="No bus routes yet" hint="Add a route and its driver, then put the children who ride on it. Only they are billed for the bus." />}
      <datalist id="children">{names.map((n) => <option key={n} value={n} />)}</datalist>
    </div>
  );
}
