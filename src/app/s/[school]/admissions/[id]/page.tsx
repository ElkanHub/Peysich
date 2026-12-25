import { fmtDate } from "@/lib/day";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { applicants, applicantNotes, applicantGuardians, levels } from "@/db/schema";
import { requireModule } from "@/core/school-context";
import { getIntakeConfig, parseDocs, STAGE_LABEL } from "@/modules/admissions/config";
import { Sheet, SheetForm } from "@/ui/sheet";
import { ConfirmButton } from "@/ui/confirm";
import { Card, Field, PageHeader, inputCls, btnCls, btnGhostCls } from "@/ui/kit";
import { SubmitButton } from "@/ui/feedback";
import { Facts } from "@/ui/person";
import { relationOptions } from "@/app/s/[school]/students/student-form";
import {
  updateApplicant, moveStage, saveScreening, toggleDoc, makeOffer,
  resendOffer, admitApplicant, addNote, addApplicantGuardian, removeApplicantGuardian,
} from "../actions";

const STEPS = ["new", "screening", "offer", "admitted"];

/** The applicant file — everything before they are a student. The left
 *  side is the record; the next thing to do is always the button at the top. */
export default async function ApplicantFile({ params }: {
  params: Promise<{ school: string; id: string }>;
}) {
  const { school: slug, id } = await params;
  const { school } = await requireModule(slug, "admissions", ["admin"]);
  const [a] = await db.select().from(applicants)
    .where(and(eq(applicants.id, id), eq(applicants.schoolId, school.id)));
  if (!a) notFound();
  const cfg = getIntakeConfig(school.settings);
  const [lvs, notes, gList] = await Promise.all([
    db.select().from(levels).where(eq(levels.schoolId, school.id)).orderBy(levels.sortOrder),
    db.select().from(applicantNotes).where(eq(applicantNotes.applicantId, a.id))
      .orderBy(desc(applicantNotes.createdAt)).limit(20),
    db.select().from(applicantGuardians).where(eq(applicantGuardians.applicantId, a.id))
      .orderBy(applicantGuardians.sortOrder),
  ]);
  const phones = [...new Set(gList.map((g) => g.phone))];
  const emails = [...new Set(gList.map((g) => g.email).filter(Boolean))];
  const defaultOffer = `${school.name}: Good news! ${a.name} has been offered a place. ` +
    `Please visit the school office to confirm and complete enrolment.`;
  const got = parseDocs(a.docs);
  const stepIdx = STEPS.indexOf(a.status);
  const age = a.dob ? Math.floor((Date.now() - Date.parse(a.dob)) / (365.25 * 86400000)) : null;
  const first = a.name.split(/\s+/)[0];

  return (
    <div className="max-w-4xl">
      <PageHeader title={a.name}
        sub={`${lvs.find((l) => l.id === a.levelId)?.name ?? "No level yet"}, asked on ${fmtDate(a.createdAt)}.`} action={
        a.status === "admitted" ? (a.admittedStudentId ? { href: `/students/${a.admittedStudentId}`, label: "Open their page" } : undefined)
        : a.status === "offer" || a.status === "waitlist" ? <form action={admitApplicant.bind(null, slug, a.id)}><SubmitButton className={btnCls} pendingText="One moment…">Admit {first}</SubmitButton></form>
        : a.status === "rejected" ? undefined : (
          <Sheet id="offer" label="Make an offer" title={`Offer ${first} a place`} sub="It goes to every parent on the list.">
            <SheetForm action={makeOffer.bind(null, slug, a.id)} save="Send the offer" pending="Sending…"
              confirm={{ title: "Send the offer?", body: `By SMS to ${phones.length} phone${phones.length === 1 ? "" : "s"}${emails.length ? ` and by email to ${emails.length}` : ""}. There is no un-send.`, label: "Send it" }}>
              <Field label="The message"><textarea name="message" rows={6} defaultValue={defaultOffer} className={inputCls} /></Field>
              <Field label="They answer by" optional><input name="deadline" type="date" className={inputCls} /></Field>
            </SheetForm>
          </Sheet>
        )} />

      <ol className="mb-5 grid grid-cols-4 gap-1" aria-label="How far it has come">
        {STEPS.map((s, i) => {
          const at = a.status === s, past = stepIdx > i;
          return <li key={s} aria-current={at ? "step" : undefined} className={`border-t-4 pt-1.5 text-[13.5px] ${at ? "border-primary font-semibold" : past ? "border-primary/40 text-muted-foreground" : "border-border text-muted-foreground"}`}>{STAGE_LABEL[s]}</li>;
        })}
      </ol>
      {a.status === "waitlist" && (
        <p className="mb-4 rounded-md bg-warning-soft px-3 py-2 text-sm">
          <b>On the waiting list.</b>{a.decisionReason ? ` ${a.decisionReason}.` : ""}
        </p>
      )}
      {a.status === "rejected" && (
        <p className="mb-4 rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">
          <b>Turned down{a.decidedAt ? ` on ${fmtDate(a.decidedAt)}` : ""}.</b>{a.decisionReason ? ` ${a.decisionReason}.` : ""}
        </p>
      )}

      <div className="grid items-start gap-4 md:grid-cols-2">
        {/* ── the record ── */}
        <div className="space-y-4">
          <Card>
            <h2 className="text-[16px] font-semibold">About {first}</h2>
            <Facts missing={null} rows={[
              ["Date of birth", a.dob ? `${fmtDate(a.dob, { year: true })}${age !== null ? ` (${age})` : ""}` : null], ["Boy or girl", a.sex === "male" ? "Boy" : a.sex === "female" ? "Girl" : null],
              ["School now", a.prevSchool], ["Heard of us from", a.source],
              ["Interview", a.interviewAt ? fmtDate(a.interviewAt) : null], ["Entrance test", a.testScore !== null ? `${a.testScore} of ${cfg.testMax}, ${a.testScore >= cfg.testCutoff ? "passed" : `under the pass mark of ${cfg.testCutoff}`}` : null],
            ]} />
            <div className="mt-3 flex flex-wrap gap-2">
              <Sheet id="edit" look="ghost" label="Change details" title="Change details" sub={a.name}>
                <SheetForm action={updateApplicant.bind(null, slug, a.id)} save="Save">
                  <Field label="Full name"><input name="name" defaultValue={a.name} required className={inputCls} /></Field>
                  <Field label="Level they want"><select name="levelId" defaultValue={a.levelId} className={inputCls}>{lvs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Date of birth"><input name="dob" type="date" defaultValue={a.dob ?? ""} className={inputCls} /></Field>
                    <Field label="Boy or girl"><select name="sex" defaultValue={a.sex ?? ""} className={inputCls}><option value="">Not said</option><option value="female">Girl</option><option value="male">Boy</option></select></Field>
                  </div>
                  <Field label="Parent's name"><input name="guardianName" defaultValue={a.guardianName ?? ""} className={inputCls} /></Field>
                  <Field label="Parent's phone"><input name="guardianPhone" type="tel" defaultValue={a.guardianPhone} required className={inputCls} /></Field>
                  <Field label="School they attend now"><input name="prevSchool" defaultValue={a.prevSchool ?? ""} className={inputCls} /></Field>
                  <Field label="How they heard of you"><input name="source" defaultValue={a.source ?? ""} className={inputCls} /></Field>
                </SheetForm>
              </Sheet>
              <Sheet id="screening" look="ghost" label="Interview and test" title="Interview and test">
                <SheetForm action={saveScreening.bind(null, slug, a.id)} save="Save">
                  <Field label="Interview date"><input name="interviewAt" type="date" defaultValue={a.interviewAt ?? ""} className={inputCls} /></Field>
                  <Field label={`Test mark, out of ${cfg.testMax}`}><input name="testScore" type="number" min={0} max={cfg.testMax} defaultValue={a.testScore ?? ""} className={inputCls + " !w-28"} /></Field>
                </SheetForm>
              </Sheet>
            </div>
          </Card>

          <Card>
            <h2 className="text-[16px] font-semibold">Parents</h2>
            <p className="text-[14px] text-muted-foreground">The offer goes to each of them.</p>
            <ul className="mt-1 divide-y divide-border">
              {gList.map((g) => (
                <li key={g.id} className="flex min-h-14 items-center justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-medium">{g.name} <span className="font-normal capitalize text-muted-foreground">{g.relation}</span></span>
                    <span className="block truncate text-[13.5px] text-muted-foreground" data-nums="">{g.phone}{g.email ? `, ${g.email}` : ""}</span>
                  </span>
                  {gList.length > 1 && (
                    <form action={removeApplicantGuardian.bind(null, slug, a.id, g.id)}>
                      <ConfirmButton danger className={btnGhostCls + " text-danger"} title={`Remove ${g.name}?`} body="They will not get the offer." confirmLabel="Remove">Remove</ConfirmButton>
                    </form>
                  )}
                </li>
              ))}
              {gList.length === 0 && <li className="py-2 text-[14.5px] text-muted-foreground">Nobody yet.</li>}
            </ul>
            <Sheet id="parent" look="link" label="Add a parent" title="Add a parent">
              <SheetForm action={addApplicantGuardian.bind(null, slug, a.id)} save="Add parent" pending="Adding…">
                <Field label="Name"><input name="name" required className={inputCls} /></Field>
                <Field label="Phone"><input name="phone" type="tel" required className={inputCls} /></Field>
                <Field label="Who"><select name="relation" className={inputCls}>{relationOptions}</select></Field>
                <Field label="Email" optional><input name="email" type="email" className={inputCls} /></Field>
              </SheetForm>
            </Sheet>
          </Card>
        </div>

        <div className="space-y-4">
          {a.status === "offer" && (
            <Card className="bg-warning-soft">
              <h2 className="text-[16px] font-semibold">Offer sent{a.offerAt ? ` on ${fmtDate(a.offerAt)}` : ""}</h2>
              <p className="text-[14.5px] text-muted-foreground">{a.offerDeadline ? `They answer by ${fmtDate(a.offerDeadline)}.` : "No date set to answer by."}</p>
              {a.offerMessage && <p className="mt-2 whitespace-pre-wrap rounded-md bg-card px-3.5 py-3 text-[15px]">{a.offerMessage}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                <Link href={`/admissions/${a.id}/offer`} className={btnGhostCls}>Print the letter</Link>
                <Sheet id="resend" look="ghost" label="Send again" title="Send the offer again">
                  <SheetForm action={resendOffer.bind(null, slug, a.id)} save="Send again" pending="Sending…"
                    confirm={{ title: "Send it again?", body: `By SMS to ${phones.length} phone${phones.length === 1 ? "" : "s"}. There is no un-send.`, label: "Send it" }}>
                    <Field label="The message"><textarea name="message" rows={6} defaultValue={a.offerMessage ?? defaultOffer} className={inputCls} /></Field>
                  </SheetForm>
                </Sheet>
              </div>
            </Card>
          )}

          <Card>
            <h2 className="text-[16px] font-semibold">Papers</h2>
            <ul className="mt-1 divide-y divide-border">
              {cfg.docs.map((d) => (
                <li key={d.key} className="flex min-h-14 items-center justify-between gap-3 py-2">
                  <span className="min-w-0"><span className="block text-[15px] font-medium">{d.label}</span><span className={`block text-[13.5px] ${got[d.key] ? "text-success" : "text-muted-foreground"}`}>{got[d.key] ? "Received" : "Not received"}</span></span>
                  <form action={toggleDoc.bind(null, slug, a.id, d.key)}><SubmitButton className={btnGhostCls} pendingText="Saving…">{got[d.key] ? "Undo" : "Received"}</SubmitButton></form>
                </li>
              ))}
            </ul>
          </Card>

          <Card>
            <h2 className="text-[16px] font-semibold">Notes</h2>
            <ul className="mt-1 divide-y divide-border">
              {notes.map((n) => <li key={n.id} className="py-2 text-[15px]">{n.body}<span className="block text-[13.5px] text-muted-foreground" data-nums="">{fmtDate(n.createdAt)}, {n.byName}</span></li>)}
              {notes.length === 0 && <li className="py-2 text-[14.5px] text-muted-foreground">Nothing noted yet.</li>}
            </ul>
            <Sheet id="note" look="link" label="Write a note" title="Write a note">
              <SheetForm action={addNote.bind(null, slug, a.id)} save="Save note">
                <Field label="What should the office remember?"><textarea name="body" rows={4} required placeholder="Mother asked about the bus route" className={inputCls} /></Field>
              </SheetForm>
            </Sheet>
          </Card>

          {a.status !== "admitted" && (
            <div className="flex flex-wrap gap-2">
              {!["offer", "waitlist"].includes(a.status) && <form action={admitApplicant.bind(null, slug, a.id)}><SubmitButton className={btnGhostCls} pendingText="One moment…">Admit without an offer</SubmitButton></form>}
              {a.status === "waitlist" || a.status === "rejected"
                ? <form action={moveStage.bind(null, slug, a.id, "screening")}><SubmitButton className={btnGhostCls} pendingText="Moving…">Look at it again</SubmitButton></form>
                : <form action={moveStage.bind(null, slug, a.id, "waitlist")}><SubmitButton className={btnGhostCls} pendingText="Moving…">Put on the waiting list</SubmitButton></form>}
              {a.status !== "rejected" && (
                <Sheet id="reject" look="danger" label="Turn down" title={`Turn ${first} down`} sub="Nothing is sent to the parents.">
                  <SheetForm action={moveStage.bind(null, slug, a.id, "rejected")} save="Turn down" danger>
                    <Field label="Why? (for the school's record)"><input name="reason" required className={inputCls} /></Field>
                  </SheetForm>
                </Sheet>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
