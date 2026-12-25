import Link from "next/link";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { academicYears, books, classes, enrollments, loans, rooms, routes, routeStudents, studentItems, students } from "@/db/schema";
import { schoolToday } from "@/core/clock";
import type { Ctx } from "@/core/school-context";
import { loadRecipients, route, routeEnv } from "@/messaging/notify";
import { EMERGENCIES } from "@/messaging/templates";
import { Field, btnGhostCls, inputCls } from "@/ui/kit";
import { SheetForm } from "@/ui/sheet";
import { cn } from "@/lib/utils";
import { enrollStudent, exitStudent } from "./actions";
import { sendEmergency } from "./emergency/actions";

type School = Ctx["school"];
type S = typeof students.$inferSelect;
const ghs = (p: number) => `GHS ${(p / 100).toLocaleString("en-GB", { minimumFractionDigits: 2 })}`;

/* What the panels behind "More" on a child's page hold. Each one loads by
   itself, after the page, so the page never waits for them. */

/** Another class, another year, or back after leaving. Shows how full each class is. */
export async function PlaceForm({ slug, school, s }: { slug: string; school: School; s: S }) {
  const [years, cls, rms, counts, history] = await Promise.all([
    db.select().from(academicYears).where(eq(academicYears.schoolId, school.id)).orderBy(academicYears.startsAt),
    db.select().from(classes).where(eq(classes.schoolId, school.id)),
    db.select().from(rooms).where(eq(rooms.schoolId, school.id)),
    db.select({ classId: students.classId, n: sql<number>`count(*)` }).from(students)
      .where(and(eq(students.schoolId, school.id), eq(students.status, "active"))).groupBy(students.classId),
    db.select().from(enrollments).where(eq(enrollments.studentId, s.id)),
  ]);
  const cap = new Map(rms.map((r) => [r.id, r.capacity])), size = new Map(counts.map((c) => [c.classId, Number(c.n)]));
  const placed = new Map(history.map((h) => [h.yearId, cls.find((c) => c.id === h.classId)?.name ?? "a class"]));
  return (
    <SheetForm action={enrollStudent.bind(null, slug, s.id)} save="Save the place">
      <Field label="Which year">
        <select name="yearId" defaultValue={years.find((y) => y.isCurrent)?.id} required className={inputCls}>
          {years.map((y) => <option key={y.id} value={y.id}>{y.name}{y.isCurrent ? ", this year" : ""}{placed.has(y.id) ? ` (now in ${placed.get(y.id)})` : ""}</option>)}
        </select>
      </Field>
      <Field label="Which class">
        <select name="classId" defaultValue={s.classId ?? ""} required className={inputCls}>
          <option value="" disabled>Choose a class</option>
          {cls.map((c) => { const seats = c.roomId ? cap.get(c.roomId) : null, n = size.get(c.id) ?? 0;
            return <option key={c.id} value={c.id}>{c.name}, {seats ? `${n} of ${seats} seats taken` : `${n} children`}</option>; })}
        </select>
      </Field>
      <Field label="Why">
        <select name="enrollType" className={inputCls}>
          <option value="enrolled">New place</option>
          <option value="promoted">Moved up</option>
          <option value="repeated">Repeating the class</option>
          <option value="transfer">Came from another school</option>
        </select>
      </Field>
      <label className="flex min-h-11 items-center gap-2.5 text-[15.5px]"><input type="checkbox" name="boarding" defaultChecked={s.boarding} /> Boarder</label>
    </SheetForm>
  );
}

/** Leaving: what is still owed or not returned, why they go, then one button. */
export async function LeaveForm({ slug, school, s }: { slug: string; school: School; s: S }) {
  const { studentBalance } = await import("@/modules/fees/engine");
  const { getFeesConfig } = await import("@/modules/fees/config");
  const gate = getFeesConfig(school.settings).clearanceGate;
  const [ledger, out, held, [bus]] = await Promise.all([
    studentBalance(school.id, s.id),
    db.select({ title: books.title }).from(loans).innerJoin(books, eq(loans.bookId, books.id))
      .where(and(eq(loans.schoolId, school.id), eq(loans.studentId, s.id), isNull(loans.returnedAt))),
    db.select().from(studentItems).where(and(eq(studentItems.studentId, s.id), isNull(studentItems.returnedAt))),
    db.select({ name: routes.name }).from(routeStudents).innerJoin(routes, eq(routeStudents.routeId, routes.id))
      .where(and(eq(routeStudents.schoolId, school.id), eq(routeStudents.studentId, s.id))),
  ]);
  const owes = gate === "off" ? 0 : Math.max(0, ledger), blocked = gate === "block" && owes > 0;
  const open = [owes > 0 && `Owes ${ghs(owes)}`, out.length > 0 && `Library books not returned: ${out.map((b) => b.title).join(", ")}`,
    held.length > 0 && `The office still holds: ${held.map((h) => `${h.itemName} (${h.location})`).join(", ")}`].filter(Boolean) as string[];
  const list = open.length > 0
    ? <ul className="space-y-1 rounded-lg bg-warning-soft px-4 py-3 text-[15px] font-medium text-warning">{open.map((o) => <li key={o}>{o}</li>)}</ul>
    : <p className="rounded-lg bg-success-soft px-4 py-3 text-[15px] font-medium text-success">Nothing owed, nothing to return.</p>;
  if (blocked) return (
    <>
      {list}
      <p className="text-[15px]">This school does not let a child leave until fees are cleared. Record the payment, or take it off as an adjustment on the Fees tab, then come back here.</p>
      <p><Link href={`/students/${s.id}?tab=fees`} className={btnGhostCls}>Go to their fees</Link></p>
    </>
  );
  return (
    <>
      {list}
      <SheetForm action={exitStudent.bind(null, slug, s.id)} save={`${s.firstName} has left`} danger>
        <Field label="Why are they leaving?">
          <select name="reason" required className={inputCls}>
            <option value="transferred">Going to another school</option>
            <option value="withdrawn">Taken out by the family</option>
            <option value="completed">Finished school</option>
            <option value="expelled">Dismissed by the school</option>
            <option value="other">Something else</option>
          </select>
        </Field>
        <Field label="Last day"><input name="exitDate" type="date" defaultValue={schoolToday(school)} className={inputCls} /></Field>
        <Field label="Which school next? (it goes on the leaving certificate)" optional><input name="exitDestination" placeholder="Sunrise Academy, Kumasi" className={inputCls} /></Field>
        <Field label="Note for the file" optional><input name="exitNote" className={inputCls} /></Field>
        {open.length > 0 && (
          <label className="flex items-start gap-2.5 text-[15px]"><input type="checkbox" name="override" className="mt-1" /> The school knows what is still open and lets them go anyway.</label>
        )}
        <p className="text-[14px] text-muted-foreground">
          Nothing is deleted. {s.firstName} comes off the registers and score sheets{bus ? ` and the ${bus.name} bus` : ""}, and the leaving certificate appears on this page. You can undo it, or bring them back later.
        </p>
      </SheetForm>
    </>
  );
}

/** One job: tell this child's parents now. Says who gets it, and how. */
export async function EmergencyForm({ slug, school, s, parents }: { slug: string; school: School; s: S; parents: { id: string; name: string }[] }) {
  if (!parents.length) return (
    <p className="text-[15.5px] font-medium text-danger">No parent is on this child&apos;s file.{s.emergencyPhone ? ` Call the emergency contact: ${s.emergencyName ?? ""} ${s.emergencyPhone}.` : ""}</p>
  );
  const [env, people] = await Promise.all([routeEnv(school.id), loadRecipients(school.id, parents.map((p) => ({ kind: "guardian" as const, id: p.id })))]);
  // who gets it, and on what: the same routing rule the send uses
  const who = parents.map((p) => {
    const r = people.get(`guardian:${p.id}`);
    const how = r ? [...new Set(route({ school, kind: "emergency_illness", vars: { child: "x", phone: "x", detail: "x" } }, r, env)
      .map((x) => ({ sms: "SMS", whatsapp: "WhatsApp", telegram: "Telegram", push: "the app", email: "email" })[x.channel]))] : [];
    return `${p.name} (${how.join(", ") || "no phone number"})`;
  });
  return (
    <SheetForm action={sendEmergency.bind(null, slug, s.id)} save="Send now" pending="Sending…" danger
      confirm={{ title: `Send to ${parents.length} parent${parents.length === 1 ? "" : "s"} now?`, label: "Send now",
        body: `${who.join("; ")}. Emergencies go by SMS (and Telegram or the app when linked), even when the SMS balance is empty. There is no un-send.` }}>
      <div className="grid grid-cols-2 gap-2.5">
        {EMERGENCIES.map(([kind, label]) => (
          <label key={kind} className="flex min-h-16 cursor-pointer items-center justify-center rounded-xl border-2 border-border bg-card px-3 py-3 text-center text-[17px] font-semibold has-[:checked]:border-danger has-[:checked]:bg-danger-soft has-[:checked]:text-danger has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-primary">
            <input type="radio" name="reason" value={kind} required className="sr-only" />
            {label}
          </label>
        ))}
      </div>
      <Field label="One short line of detail" optional><input name="detail" maxLength={120} placeholder="High temperature since break time" className={cn(inputCls, "h-12 text-[16px]")} /></Field>
      <Field label="Time to collect (only for Collect early)" optional><input name="time" type="time" className={cn(inputCls, "h-12 !w-40 text-[16px]")} /></Field>
    </SheetForm>
  );
}
