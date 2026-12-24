import { eq, desc } from "drizzle-orm";
import { db } from "@/db";
import { leaveRequests, staff } from "@/db/schema";
import { requireModule } from "@/core/school-context";
import { addLeave, setLeaveStatus } from "./actions";
import { fmtDate } from "@/lib/day";
import { Badge, Card, Empty, Field, PageHeader, Row, RowList, inputCls, btnCls, btnGhostCls } from "@/ui/kit";
import { SubmitButton } from "@/ui/feedback";

export default async function HR({ params }: { params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const { school } = await requireModule(slug, "hr", ["admin"]);
  const [rows, sf] = await Promise.all([
    db.select({
      id: leaveRequests.id, from: leaveRequests.fromDate, to: leaveRequests.toDate,
      reason: leaveRequests.reason, status: leaveRequests.status, name: staff.name,
    }).from(leaveRequests)
      .innerJoin(staff, eq(leaveRequests.staffId, staff.id))
      .where(eq(leaveRequests.schoolId, school.id))
      .orderBy(desc(leaveRequests.fromDate)).limit(40),
    db.select().from(staff).where(eq(staff.schoolId, school.id)),
  ]);

  return (
    <div className="max-w-3xl">
      <PageHeader title="Leave" sub="Who is away, and when they are back." />
      {rows.length > 0 ? (
        <RowList>
          {rows.map((r) => (
            <Row key={r.id} title={r.name} sub={`${fmtDate(r.from)}${r.to !== r.from ? ` to ${fmtDate(r.to)}` : ""}${r.reason ? ` · ${r.reason}` : ""}`}
              trailing={r.status === "pending" ? <>
                <form action={setLeaveStatus.bind(null, slug, r.id, "approved")}><SubmitButton className={btnCls} pendingText="…">Approve</SubmitButton></form>
                <form action={setLeaveStatus.bind(null, slug, r.id, "declined")}><SubmitButton className={btnGhostCls} pendingText="…">Decline</SubmitButton></form>
              </> : <Badge tone={r.status === "approved" ? "success" : "default"}>{r.status}</Badge>} />
          ))}
        </RowList>
      ) : <Empty art="empty-staff" title="Nobody is on leave" hint="When a teacher will be away, record it here so everyone knows who is missing." />}
      <Card className="mt-5">
        <h2 className="text-[16px] font-semibold">Record leave</h2>
        <form action={addLeave.bind(null, slug)} className="mt-3 grid grid-cols-2 gap-3">
          <div className="col-span-2"><Field label="Who is going?">
            <select name="staffId" required defaultValue="" className={inputCls}><option value="" disabled>Choose a person</option>{sf.filter((s) => s.status === "active").sort((a, b) => a.name.localeCompare(b.name)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          </Field></div>
          <Field label="First day away"><input name="fromDate" type="date" required className={inputCls} /></Field>
          <Field label="Last day away"><input name="toDate" type="date" required className={inputCls} /></Field>
          <div className="col-span-2"><Field label="Reason" optional><input name="reason" className={inputCls} /></Field></div>
          <SubmitButton className={btnCls + " col-span-2 sm:justify-self-start"} pendingText="Saving…">Record leave</SubmitButton>
        </form>
      </Card>
    </div>
  );
}
