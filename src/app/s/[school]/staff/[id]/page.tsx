import { schoolToday } from "@/core/clock";
import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { staff, subjects, staffTeaching } from "@/db/schema";
import { getStructure } from "@/core/academics";
import { requireSchool } from "@/core/school-context";
import { r2Enabled, presignDownload } from "@/lib/r2";
import { Card, Field, Badge, inputCls, btnCls, btnGhostCls } from "@/ui/kit";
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
  teacher: "Their classes — registers, score sheets, homework",
  bursar: "Fees, students and parents (bursar)",
  admin: "Everything (full admin)",
  none: "Nothing — no login",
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
  const save = (card: string) => updateStaffCard.bind(null, slug, id, card);
  const sigUrl = s.signatureKey && r2Enabled ? await presignDownload(s.signatureKey).catch(() => null) : null;

  return (
    <div className="max-w-3xl">
      <div className="mb-5 flex items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-soft text-lg font-semibold text-primary">
            {photoUrl
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={photoUrl} alt="" className="h-full w-full object-cover" />
              : initials}
          </span>
          <div>
            <h1 className="text-[22px] font-semibold leading-tight tracking-tight">{s.name}</h1>
            <p className="mt-0.5 text-[14px] text-muted-foreground">
              {s.staffNo ?? "—"} · {s.designation ?? TYPE_LABEL[s.staffType]}
              <span className="ml-2"><Badge tone={s.status === "active" ? "success" : "default"}>{s.status}</Badge></span>
              <span className="ml-1.5"><Badge tone={teaching ? "brand" : "default"}>{TYPE_LABEL[s.staffType]}</Badge></span>
            </p>
          </div>
        </div>
        {teaching && s.status === "active" && (
          <Link href="/staff/allocations" className={btnCls + " shrink-0"}>Classes they teach</Link>
        )}
      </div>

      {s.status === "left" && (
        <div className="mb-5 rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm">
          <p className="font-medium">Left the school on {s.exitDate}{s.exitNote ? ` — ${s.exitNote}` : ""}</p>
          <form action={reinstateStaff.bind(null, slug, id)} className="mt-1.5">
            <SubmitButton className="text-[14px] font-medium text-primary underline-offset-2 hover:underline">
              Reinstate (recorded in error / re-hired)
            </SubmitButton>
          </form>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <h2 className="font-semibold">Personal & contact</h2>
          <form action={save("personal")} className="mt-3 grid grid-cols-2 gap-2.5">
            <Field label="Full name"><input name="name" defaultValue={s.name} required className={inputCls} /></Field>
            <Field label="Phone"><input name="phone" defaultValue={s.phone ?? ""} className={inputCls} /></Field>
            <Field label="Email"><input name="email" type="email" defaultValue={s.email ?? ""} className={inputCls} /></Field>
            <Field label="Date of birth"><input name="dob" type="date" defaultValue={s.dob ?? ""} className={inputCls} /></Field>
            <Field label="Nationality"><input name="nationality" defaultValue={s.nationality ?? ""} className={inputCls} /></Field>
            <Field label="National ID"><input name="idNumber" defaultValue={s.idNumber ?? ""} className={inputCls} /></Field>
            <Field label="Address"><input name="address" defaultValue={s.address ?? ""} className={inputCls} /></Field>
            <div />
            <Field label="Emergency name"><input name="emergencyName" defaultValue={s.emergencyName ?? ""} className={inputCls} /></Field>
            <Field label="Emergency phone"><input name="emergencyPhone" defaultValue={s.emergencyPhone ?? ""} className={inputCls} /></Field>
            <SubmitButton className={btnGhostCls + " col-span-2"} pendingText="Saving…">Save</SubmitButton>
          </form>
        </Card>

        <div className="space-y-4">
          <Card>
            <h2 className="font-semibold">Login</h2>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              {s.userId ? "They can sign in." : s.staffRole === "none" ? "No login — their record still lives here." : "No login yet."}
            </p>
            {s.userId ? (
              <div className="mt-2.5 flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Opens: {ROLE_LABEL[s.staffRole] ?? s.staffRole}</span>
                <ResetPasswordButton slug={slug} kind="staff" id={s.id} />
              </div>
            ) : (
              <form action={save("access")} className="mt-2.5 grid gap-2.5">
                <Field label="What they can open">
                  <select name="staffRole" defaultValue={s.staffRole} className={inputCls}>
                    {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </Field>
                <div className="flex items-center justify-between">
                  <SubmitButton className={btnGhostCls} pendingText="Saving…">Save</SubmitButton>
                  {s.staffRole !== "none" && <StaffLoginButton slug={slug} id={s.id} />}
                </div>
              </form>
            )}
          </Card>
          <ChannelsCard slug={slug} ownerKind="staff" ownerId={s.id} back={`/staff/${s.id}`} />

          {teaching && (
            <Card>
              <div className="flex items-center justify-between">
                <h2 className="font-semibold">Teaching load</h2>
                <span className="text-[14px] text-muted-foreground" data-nums="">
                  {allocations.length} class-subject{allocations.length === 1 ? "" : "s"} · {Number(periods.n)} periods/week
                </span>
              </div>
              <dl className="mt-2.5 space-y-1.5 text-sm">
                <div className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">Class teacher of</dt>
                  <dd className="text-right">{homeClasses.length ? homeClasses.map((c) => c.name).join(", ") : "—"}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="shrink-0 text-muted-foreground">Subject teaching</dt>
                  <dd className="text-right">
                    {allocations.length
                      ? allocations.map((a) => `${a.subjectName} — ${a.className}`).join(";  ")
                      : <span className="text-muted-foreground">None yet</span>}
                  </dd>
                </div>
              </dl>
              <Link href="/staff/allocations" className="mt-2.5 inline-block text-[14px] font-medium text-primary">
                Classes they teach →
              </Link>
            </Card>
          )}
        </div>

        <Card className="md:col-span-2">
          <h2 className="font-semibold">Add more details</h2>
          <p className="mt-0.5 text-[14px] text-muted-foreground">Open a group when you have the information. Nothing here is required.</p>
          <div className="mt-2">
            <Group title="Employment">
              <form action={save("employment")} className="grid grid-cols-2 gap-2.5">
                <Field label="Employee ID"><input name="staffNo" defaultValue={s.staffNo ?? ""} className={inputCls} /></Field>
                <Field label="Job title"><input name="designation" defaultValue={s.designation ?? ""} placeholder="Lead Teacher · Head Cook · Driver" className={inputCls} /></Field>
                <Field label="What they do">
                  <select name="staffType" defaultValue={s.staffType} className={inputCls}>
                    <option value="teaching">Teacher</option>
                    <option value="admin">Office</option>
                    <option value="support">Support</option>
                  </select>
                </Field>
                <Field label="Employment">
                  <select name="employmentType" defaultValue={s.employmentType} className={inputCls}>
                    <option value="full_time">Full-time</option>
                    <option value="part_time">Part-time</option>
                    <option value="contract">Contract</option>
                  </select>
                </Field>
                <Field label="Joined"><input name="joinedOn" type="date" defaultValue={s.joinedOn ?? ""} className={inputCls} /></Field>
                <Field label="Probation ends"><input name="probationEnd" type="date" defaultValue={s.probationEnd ?? ""} className={inputCls} /></Field>
                <SubmitButton className={btnGhostCls + " col-span-2 mt-1"} pendingText="Saving…">Save</SubmitButton>
              </form>
            </Group>

            {teaching && (
              <Group title="Qualifications">
                <form action={save("qualifications")} className="grid grid-cols-2 gap-2.5">
                  <Field label="Highest qualification"><input name="qualification" defaultValue={s.qualification ?? ""} placeholder="B.Ed Basic Education" className={inputCls} /></Field>
                  <Field label="Institution"><input name="institution" defaultValue={s.institution ?? ""} className={inputCls} /></Field>
                  <Field label="Teacher licence / GES no."><input name="licenseNo" defaultValue={s.licenseNo ?? ""} className={inputCls} /></Field>
                  <div />
                  <div className="col-span-2">
                    <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Subjects qualified to teach</p>
                    {subs.length === 0
                      ? <p className="text-sm text-muted-foreground">Set up subjects in Settings first.</p>
                      : (
                        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                          {subs.map((sub) => (
                            <label key={sub.id} className="flex items-center gap-2 text-sm">
                              <input type="checkbox" name={`comp_${sub.name}`}
                                defaultChecked={s.competencies.includes(sub.name)} /> {sub.name}
                            </label>
                          ))}
                        </div>
                      )}
                  </div>
                  <SubmitButton className={btnGhostCls + " col-span-2 mt-1"} pendingText="Saving…">Save</SubmitButton>
                </form>
              </Group>
            )}

            <Group title="Bank & SSNIT">
              <p className="mb-2.5 text-[13px] text-muted-foreground">Visible to school admins only.</p>
              <form action={save("payroll")} className="grid grid-cols-2 gap-2.5">
                <Field label="Bank"><input name="bankName" defaultValue={s.bankName ?? ""} className={inputCls} /></Field>
                <Field label="Branch"><input name="bankBranch" defaultValue={s.bankBranch ?? ""} className={inputCls} /></Field>
                <Field label="Account no."><input name="accountNo" defaultValue={s.accountNo ?? ""} className={inputCls} /></Field>
                <Field label="SSNIT"><input name="ssnitNo" defaultValue={s.ssnitNo ?? ""} className={inputCls} /></Field>
                <Field label="TIN"><input name="tinNo" defaultValue={s.tinNo ?? ""} className={inputCls} /></Field>
                <Field label="Monthly salary (GHS)">
                  <input name="salaryGhs" type="number" step="0.01" min="0"
                    defaultValue={s.salaryPesewas ? s.salaryPesewas / 100 : ""} className={inputCls} />
                </Field>
                <SubmitButton className={btnGhostCls + " col-span-2 mt-1"} pendingText="Saving…">Save</SubmitButton>
              </form>
              {s.salaryPesewas != null && (
                <p className="mt-2 text-[13px] text-muted-foreground" data-nums="">Current: {ghs(s.salaryPesewas)}/month</p>
              )}
            </Group>

            <Group title="Photo">
              <StaffPhotoUploader slug={slug} staffId={id} enabled={r2Enabled} currentUrl={photoUrl} initials={initials} />
            </Group>

            <Group title="Signature">
              <DocImageUploader slug={slug} slot={`staff:${id}`} label="Signature"
                hint="signs report cards as Class Teacher / Form Master — draw it, sign on a phone, or upload"
                enabled={r2Enabled} currentUrl={sigUrl} />
              {s.signatureKey && (
                <form action={clearDocImage.bind(null, slug, `staff:${id}` as const)} className="mt-1">
                  <SubmitButton className="text-[12.5px] text-danger underline-offset-2 hover:underline"
                    pendingText="Removing…">Remove signature</SubmitButton>
                </form>
              )}
            </Group>
          </div>
        </Card>

        {s.status === "active" && (
          <Card className="md:col-span-2">
            <h2 className="font-semibold text-danger">Leaving</h2>
            <p className="mt-0.5 text-[14px] text-muted-foreground">
              Marks the record as left (never deleted) and frees their class-teacher seat and every subject. You can undo it from the toast.
            </p>
            <form action={markStaffLeft.bind(null, slug, id)} className="mt-3 grid grid-cols-2 gap-2.5">
              <Field label="Last working day">
                <input name="exitDate" type="date" defaultValue={schoolToday(school)} className={inputCls} />
              </Field>
              <Field label="Note"><input name="exitNote" placeholder="Resigned — relocating" className={inputCls} /></Field>
              <SubmitButton className={btnGhostCls + " col-span-2 text-danger"} pendingText="Recording…">
                Mark as left
              </SubmitButton>
            </form>
          </Card>
        )}
      </div>
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="group border-b border-border last:border-b-0">
      <summary className="flex cursor-pointer items-center justify-between py-3 text-[15px] font-medium">
        {title}<span className="text-muted-foreground transition-transform group-open:rotate-90">›</span>
      </summary>
      <div className="pb-4">{children}</div>
    </details>
  );
}
