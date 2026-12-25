import { Phone } from "lucide-react";
import { fmtDate } from "@/lib/day";
import { Facts, PersonHeader } from "@/ui/person";
import { schoolToday } from "@/core/clock";
import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { staff, subjects, staffTeaching } from "@/db/schema";
import { getStructure } from "@/core/academics";
import { requireSchool } from "@/core/school-context";
import { r2Enabled, presignDownload } from "@/lib/r2";
import { Sheet, SheetForm } from "@/ui/sheet";
import { ConfirmButton } from "@/ui/confirm";
import { Card, Field, RowList, SectionHead, inputCls, btnCls, btnGhostCls } from "@/ui/kit";
import { ResetPasswordButton } from "@/ui/issue-login";
import { StaffLoginButton } from "../login-button";
import { SubmitButton } from "@/ui/feedback";
import { ChannelsCard } from "@/messaging/channels-card";
import { StaffPhotoUploader } from "../photo";
import { DocImageUploader } from "../../settings/doc-sign";
import { clearDocImage } from "../../settings/docsign-actions";
import { updateStaffCard, markStaffLeft, reinstateStaff } from "../staff-actions";

const ghs = (p: number) => `GHS ${(p / 100).toLocaleString(undefined, { minimumFractionDigits: 2 })}`;
const TYPE_LABEL: Record<string, string> = { teaching: "Teacher", admin: "Office", support: "Support" };
const ROLE_LABEL: Record<string, string> = {
  teacher: "Their own classes",
  bursar: "Fees, students and parents",
  admin: "Everything",
  none: "Nothing, no login",
};

/** THE STAFF FILE — one employee, everything HR keeps: personal, contract,
 *  qualifications, payroll (admins only), portal access, teaching load. */
export default async function StaffFile({ params }: {
  params: Promise<{ school: string; id: string }>;
}) {
  const { school: slug, id } = await params;
  const { school } = await requireSchool(slug, ["admin"]);
  const [s] = await db.select().from(staff)
    .where(and(eq(staff.id, id), eq(staff.schoolId, school.id)));
  if (!s) notFound();
  const teaching = s.staffType === "teaching";

  // the teaching card reads the PROFILE model: class roles, subject roles
  // with their levels, and resolved periods (per-period choices included)
  const S = await getStructure(school.id);
  const subs = teaching
    ? await db.select().from(subjects).where(eq(subjects.schoolId, school.id)).orderBy(subjects.name)
    : [];
  const homeClasses = S.classes.filter((c) => c.classTeacherId === id)
    .map((c) => ({ id: c.id, name: c.name }));
  const levelNameById = new Map(S.levels.map((l) => [l.id, l.name]));
  const parseLv = (raw: string | null) => {
    try { const a = JSON.parse(raw || "[]"); return Array.isArray(a) ? (a as string[]) : []; } catch { return []; }
  };
  const myProfiles = await db.select().from(staffTeaching).where(and(
    eq(staffTeaching.schoolId, school.id), eq(staffTeaching.staffId, id)));
  const allocations = [
    ...S.classes.filter((c) => myProfiles.some((r) => r.kind === "class" && r.classId === c.id))
      .map((c) => ({ className: c.name, subjectName: "class assistant" })),
    ...myProfiles.filter((r) => r.kind === "subject").map((r) => ({
      className: parseLv(r.levelIds).map((lid) => levelNameById.get(lid)).filter(Boolean).join(", ") || "—",
      subjectName: `${S.subjectById.get(r.subjectId ?? "")?.name ?? "?"}${r.role === "assistant" ? " (assistant)" : ""}`,
    })),
  ];
  const periods = { n: S.entries.filter((e) => S.teacherFor(e.classId, e.subjectId, e.teacherId) === id).length };
  const photoUrl = s.photoUrl && r2Enabled ? await presignDownload(s.photoUrl) : null;
  const initials = s.name.split(" ").map((w) => w[0]).slice(0, 2).join("");
  const say = (...v: (string | null)[]) => v.filter(Boolean).join(", ") || "Not filled in";
  const save = (card: string) => updateStaffCard.bind(null, slug, id, card);
  const sigUrl = s.signatureKey && r2Enabled ? await presignDownload(s.signatureKey).catch(() => null) : null;

  return (
    <div className="max-w-3xl">
      <PersonHeader name={s.name} photoUrl={photoUrl} sub={[s.designation ?? TYPE_LABEL[s.staffType], s.staffNo, s.status === "active" ? null : "Left the school"].filter(Boolean).join(" · ")}
        actions={<>
          {s.phone && <a href={`tel:${s.phone.replace(/\s/g, "")}`} className={btnCls}><Phone size={16} /> Call</a>}
          {teaching && s.status === "active" && <Link href="/staff/allocations" className={btnGhostCls}>What they teach</Link>}
        </>} />

      {s.status === "left" && (
        <div className="mb-5 rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm">
          <p className="font-medium">Left on {fmtDate(s.exitDate, { year: true })}{s.exitNote ? `. ${s.exitNote}` : ""}</p>
          <form action={reinstateStaff.bind(null, slug, id)} className="mt-1.5">
            <SubmitButton className="text-[14px] font-medium text-primary underline-offset-2 hover:underline">
              Bring them back
            </SubmitButton>
          </form>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <h2 className="text-[16px] font-semibold">About {s.name.split(" ")[0]}</h2>
          <Facts missing="Add them below when you have them." rows={[
            ["Phone", s.phone], ["Email", s.email], ["Date of birth", s.dob ? fmtDate(s.dob, { year: true }) : null], ["Joined", s.joinedOn ? fmtDate(s.joinedOn, { year: true }) : null],
            ["Qualification", teaching ? s.qualification : undefined], ["Emergency contact", [s.emergencyName, s.emergencyPhone].filter(Boolean).join(", ")],
          ]} />
        </Card>

        <div className="space-y-4">
          <Card>
            <h2 className="font-semibold">Login</h2>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              {s.userId ? "They can sign in and use the app." : s.staffRole === "none" ? "They do not need a login." : "No login yet."}
            </p>
            {s.userId ? (
              <div className="mt-2.5 flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Can open: {ROLE_LABEL[s.staffRole] ?? s.staffRole}</span>
                <ResetPasswordButton slug={slug} kind="staff" id={s.id} />
              </div>
            ) : (
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[14.5px]">
                <span className="text-muted-foreground">Would open: {ROLE_LABEL[s.staffRole] ?? s.staffRole}</span>
                <span className="flex flex-wrap items-center gap-2">
                  <Sheet id="access" look="ghost" label="Change" title="What they can open">
                    <SheetForm action={save("access")} save="Save">
                      <Field label="Their login opens">
                        <select name="staffRole" defaultValue={s.staffRole} className={inputCls}>
                          {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </select>
                      </Field>
                    </SheetForm>
                  </Sheet>
                  {s.staffRole !== "none" && <StaffLoginButton slug={slug} id={s.id} />}
                </span>
              </div>
            )}
          </Card>
          <ChannelsCard slug={slug} ownerKind="staff" ownerId={s.id} back={`/staff/${s.id}`} />

          {teaching && (
            <Card>
              <div className="flex items-center justify-between">
                <h2 className="font-semibold">Teaches</h2>
                <span className="text-[14px] text-muted-foreground" data-nums="">
                  {Number(periods.n)} lessons a week
                </span>
              </div>
              <dl className="mt-2.5 space-y-1.5 text-sm">
                <div className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">Class teacher of</dt>
                  <dd className="text-right">{homeClasses.length ? homeClasses.map((c) => c.name).join(", ") : "—"}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="shrink-0 text-muted-foreground">Subjects</dt>
                  <dd className="text-right">
                    {allocations.length
                      ? allocations.map((a) => `${a.subjectName} (${a.className})`).join(", ")
                      : <span className="text-muted-foreground">None yet</span>}
                  </dd>
                </div>
              </dl>
              <Link href="/staff/allocations" className="mt-2.5 inline-block text-[14px] font-medium text-primary">
                Change what they teach →
              </Link>
            </Card>
          )}
        </div>

        <div className="md:col-span-2">
          <SectionHead title="Add or change details" className="mt-2" />
          <RowList>
            <Sheet id="contact" look="row" rowTitle="Name, phone and contact" rowSub={say(s.phone, s.email)} title="Name, phone and contact">
              <SheetForm action={save("personal")} save="Save">
                <Field label="Full name"><input name="name" defaultValue={s.name} required className={inputCls} /></Field>
                <Field label="Phone"><input name="phone" type="tel" defaultValue={s.phone ?? ""} className={inputCls} /></Field>
                <Field label="Email"><input name="email" type="email" defaultValue={s.email ?? ""} className={inputCls} /></Field>
                <Field label="Date of birth"><input name="dob" type="date" defaultValue={s.dob ?? ""} className={inputCls} /></Field>
                <Field label="Address"><input name="address" defaultValue={s.address ?? ""} className={inputCls} /></Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Nationality"><input name="nationality" defaultValue={s.nationality ?? ""} className={inputCls} /></Field>
                  <Field label="National ID"><input name="idNumber" defaultValue={s.idNumber ?? ""} className={inputCls} /></Field>
                  <Field label="Emergency name"><input name="emergencyName" defaultValue={s.emergencyName ?? ""} className={inputCls} /></Field>
                  <Field label="Emergency phone"><input name="emergencyPhone" type="tel" defaultValue={s.emergencyPhone ?? ""} className={inputCls} /></Field>
                </div>
              </SheetForm>
            </Sheet>
            <Sheet id="job" look="row" rowTitle="Their job" rowSub={say(s.designation ?? TYPE_LABEL[s.staffType], s.staffNo)} title="Their job">
              <SheetForm action={save("employment")} save="Save">
                <Field label="Job title"><input name="designation" defaultValue={s.designation ?? ""} placeholder="Lead teacher, head cook, driver" className={inputCls} /></Field>
                <Field label="What they do">
                  <select name="staffType" defaultValue={s.staffType} className={inputCls}>
                    <option value="teaching">Teacher</option>
                    <option value="admin">Office</option>
                    <option value="support">Support</option>
                  </select>
                </Field>
                <Field label="Hours">
                  <select name="employmentType" defaultValue={s.employmentType} className={inputCls}>
                    <option value="full_time">Full-time</option>
                    <option value="part_time">Part-time</option>
                    <option value="contract">Contract</option>
                  </select>
                </Field>
                <Field label="Staff number"><input name="staffNo" defaultValue={s.staffNo ?? ""} className={inputCls} /></Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Joined"><input name="joinedOn" type="date" defaultValue={s.joinedOn ?? ""} className={inputCls} /></Field>
                  <Field label="Probation ends"><input name="probationEnd" type="date" defaultValue={s.probationEnd ?? ""} className={inputCls} /></Field>
                </div>
              </SheetForm>
            </Sheet>
            {teaching && (
              <Sheet id="qualifications" look="row" rowTitle="Qualifications" rowSub={say(s.qualification, s.institution)} title="Qualifications">
                <SheetForm action={save("qualifications")} save="Save">
                  <Field label="Highest qualification"><input name="qualification" defaultValue={s.qualification ?? ""} placeholder="B.Ed Basic Education" className={inputCls} /></Field>
                  <Field label="Where from"><input name="institution" defaultValue={s.institution ?? ""} className={inputCls} /></Field>
                  <Field label="Teacher licence or GES number"><input name="licenseNo" defaultValue={s.licenseNo ?? ""} className={inputCls} /></Field>
                  <fieldset>
                    <legend className="mb-1 text-[14px] font-medium text-foreground/80">Can teach</legend>
                    {subs.length === 0 ? <p className="text-[14.5px] text-muted-foreground">Add your subjects under School settings first.</p> : (
                      <div className="grid grid-cols-1 sm:grid-cols-2">
                        {subs.map((sub) => (
                          <label key={sub.id} className="flex min-h-11 items-center gap-2.5 text-[15px]">
                            <input type="checkbox" name={`comp_${sub.name}`} defaultChecked={s.competencies.includes(sub.name)} /> {sub.name}
                          </label>
                        ))}
                      </div>
                    )}
                  </fieldset>
                </SheetForm>
              </Sheet>
            )}
            <Sheet id="pay" look="row" rowTitle="Pay, bank and SSNIT" rowSub={s.salaryPesewas != null ? `${ghs(s.salaryPesewas)} a month` : say(s.bankName)} title="Pay, bank and SSNIT" sub="Only school admins see this.">
              <SheetForm action={save("payroll")} save="Save">
                <Field label="Monthly salary in GHS"><input name="salaryGhs" type="number" step="0.01" min="0" inputMode="decimal" defaultValue={s.salaryPesewas ? s.salaryPesewas / 100 : ""} className={inputCls} /></Field>
                <Field label="Bank"><input name="bankName" defaultValue={s.bankName ?? ""} className={inputCls} /></Field>
                <Field label="Branch"><input name="bankBranch" defaultValue={s.bankBranch ?? ""} className={inputCls} /></Field>
                <Field label="Account number"><input name="accountNo" defaultValue={s.accountNo ?? ""} className={inputCls} /></Field>
                <Field label="SSNIT number"><input name="ssnitNo" defaultValue={s.ssnitNo ?? ""} className={inputCls} /></Field>
                <Field label="TIN"><input name="tinNo" defaultValue={s.tinNo ?? ""} className={inputCls} /></Field>
              </SheetForm>
            </Sheet>
            <Sheet id="photo" look="row" rowTitle="Photo" rowSub={photoUrl ? "Added" : "Not added yet"} title="Photo">
              <StaffPhotoUploader slug={slug} staffId={id} enabled={r2Enabled} currentUrl={photoUrl} initials={initials} />
            </Sheet>
            <Sheet id="signature" look="row" rowTitle="Signature" rowSub={s.signatureKey ? "Added. It signs report cards" : "Not added yet. It signs report cards"} title="Signature" sub="Printed on report cards as class teacher or form master.">
              <DocImageUploader slug={slug} slot={`staff:${id}`} label="Signature" hint="Draw it, sign on a phone, or upload a picture"
                enabled={r2Enabled} currentUrl={sigUrl} />
              {s.signatureKey && (
                <form action={clearDocImage.bind(null, slug, `staff:${id}` as const)}>
                  <ConfirmButton danger className={btnGhostCls + " text-danger"} title="Remove this signature?" body="Report cards print without it until another is added." confirmLabel="Remove it">Remove signature</ConfirmButton>
                </form>
              )}
            </Sheet>
          </RowList>
          {s.status === "active" && (
            <Sheet id="exit" look="danger" className="mt-5" label={`${s.name.split(" ")[0]} is leaving the school`} title={`${s.name.split(" ")[0]} is leaving`} sub="Their record is kept, and you can undo it.">
              <SheetForm action={markStaffLeft.bind(null, slug, id)} save="Mark as left" danger>
                <Field label="Last working day"><input name="exitDate" type="date" defaultValue={schoolToday(school)} className={inputCls} /></Field>
                <Field label="Note" optional><input name="exitNote" className={inputCls} /></Field>
                <p className="text-[14.5px] text-muted-foreground">Their classes and subjects become free for someone else.</p>
              </SheetForm>
            </Sheet>
          )}
        </div>
      </div>
    </div>
  );
}
