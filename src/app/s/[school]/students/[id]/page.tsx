import { Phone } from "lucide-react";
import { childTerms } from "@/core/attendance-book";
import { balancesFor } from "@/modules/fees/engine";
import { fmtDate } from "@/lib/day";
import { Facts, Fold, PersonHeader } from "@/ui/person";
import { schoolToday } from "@/core/clock";
import { classDuring } from "@/core/placement";
import { getViewingTerm, pickerTerms } from "@/core/terms";
import { Panel } from "@/ui/panel";
import { TermPicker } from "@/ui/term-picker";
import { Account } from "./account";
import { SchoolLife } from "./school-life";
import Link from "next/link";
import { and, eq, desc } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "@/db";
import {
  students, classes, guardians, studentGuardians, 
  studentFiles, studentItems, rooms, user as userTable,
} from "@/db/schema";
import { requireSchool, getCurrentTerm, getTeacherScope } from "@/core/school-context";
import { r2Enabled, presignDownload } from "@/lib/r2";
import { Card, DataTable, Field, Stat, StatStrip, Tabs, Tr, Td, Badge, Empty, inputCls, btnCls, btnGhostCls } from "@/ui/kit";
import { IssueLoginButton, ResetPasswordButton } from "@/ui/issue-login";
import { PhotoUploader, DocumentUploader } from "./uploaders";
import { addStudentItem, returnStudentItem, savePaymentNote, cancelExit, updateStudentDetails } from "./actions";
import { addGuardianToStudent } from "../../guardians/actions";
import { SubmitButton } from "@/ui/feedback";

const ghs = (p: number) => `GHS ${(p / 100).toLocaleString(undefined, { minimumFractionDigits: 2 })}`;
const TABS = ["profile", "academics", "performance", "fees", "documents"] as const;
const TAB_LABEL = { profile: "Profile", academics: "School life", performance: "Marks", fees: "Fees", documents: "Papers" };

/** THE STUDENT FILE — everything the office knows about one child, in one
 *  place: profile, academic history, digital documents + physical custody
 *  register, and the money story. Tabs are URL state; actions stay put. */
export default async function StudentFile({ params, searchParams }: {
  params: Promise<{ school: string; id: string }>;
  searchParams: Promise<{ tab?: string; t?: string }>;
}) {
  const { school: slug, id } = await params;
  const sp = await searchParams;
  const { school, user, modules, grants } = await requireSchool(slug, ["admin", "teacher"]);
  const isAdmin = ["admin", "platform_admin"].includes(user.role);
  // money and custody are office business — teachers get profile + academics
  const visibleTabs = isAdmin ? TABS : (["profile", "academics", "performance"] as const);
  const tab = (visibleTabs as readonly string[]).includes(sp.tab ?? "") ? sp.tab as typeof TABS[number] : "profile";

  const [s] = await db.select().from(students)
    .where(and(eq(students.id, id), eq(students.schoolId, school.id)));
  if (!s) notFound();
  if (!isAdmin) { // teachers open only THEIR students' files
    const scope = await getTeacherScope(school.id, user.id);
    if (!s.classId || !scope?.allClassIds.has(s.classId)) notFound();
  }
  const [cls] = s.classId ? await db.select().from(classes).where(eq(classes.id, s.classId)) : [null];
  const [room] = cls?.roomId ? await db.select().from(rooms).where(eq(rooms.id, cls.roomId)) : [null];
  const viewing = tab === "performance" ? await getViewingTerm(school.id, sp.t) : null;
  const photoUrl = s.photoUrl && r2Enabled ? await presignDownload(s.photoUrl) : null;
  const term = await getCurrentTerm(school.id), canFees = modules.has("fees") && (!grants || grants.tabs.has("fees"));
  const [atts, balances] = tab !== "profile" ? [null, null] : await Promise.all([
    term ? childTerms(school.id, term, { studentIds: [id] }) : null, isAdmin && canFees ? balancesFor(school.id, [id]) : null,
  ]);
  const att = atts?.get(id) ?? null, owes = Math.max(0, balances?.get(id) ?? 0);
  const [login] = s.userId
    ? await db.select({ username: userTable.username, email: userTable.email })
        .from(userTable).where(eq(userTable.id, s.userId))
    : [null];

  const gs = await db.select({
    id: guardians.id, name: guardians.name, phone: guardians.phone,
    relation: guardians.relation, occupation: guardians.occupation,
    contactPref: guardians.contactPref, isPrimary: studentGuardians.isPrimary,
  })
    .from(studentGuardians)
    .innerJoin(guardians, eq(studentGuardians.guardianId, guardians.id))
    .where(eq(studentGuardians.studentId, id));
  const first = gs.find((g) => g.isPrimary) ?? gs[0];

  return (
    <div className="max-w-3xl">
      <PersonHeader name={[s.firstName, s.otherNames, s.lastName].filter(Boolean).join(" ")} photoUrl={photoUrl}
        sub={<>{s.status === "active" ? cls?.name ?? "No class yet" : s.status === "alumni" ? "Finished school" : "Left the school"} · <span data-nums="">{s.admissionNo}</span>{s.boarding ? " · Boarder" : ""}</>}
        actions={<>
          {isAdmin && canFees && <Link href={`/fees?q=${encodeURIComponent(`${s.firstName} ${s.lastName}`)}`} className={btnCls}>Record payment</Link>}
          {first && <a href={`tel:${first.phone.replace(/\s/g, "")}`} className={btnGhostCls}><Phone size={16} /> Call {first.relation === "mother" || first.relation === "father" ? first.relation : "parent"}</a>}
        </>}
        more={<>
          {isAdmin && <Link href={`/students/${id}/edit`}>Edit details</Link>}
          {s.status === "active" && <Link href={`/students/${id}/emergency`}>Emergency: who to call</Link>}
          {isAdmin && <Link href={`/students/${id}/enroll`}>{s.status === "active" ? "Change class or year" : "Bring back to school"}</Link>}
          {isAdmin && s.status === "active" && <Link href={`/students/${id}/exit`} className="text-danger">Leaving the school</Link>}
        </>} />

      {/* offboarded file: the exit record, its documents, and the way back */}
      {s.exitReason && s.status !== "active" && (
        <div className="mb-5 rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm">
          <p className="font-medium">
            Left on {fmtDate(s.exitDate, { year: true })}: {s.exitReason}{s.exitDestination ? `, to ${s.exitDestination}` : ""}
          </p>
          {s.exitNote && <p className="mt-0.5 text-[14px] text-muted-foreground">{s.exitNote}</p>}
          <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[14px]">
            <Link href={`/students/${id}/leaving-certificate`} className="font-medium text-primary">
              Leaving certificate and final statement
            </Link>
            {isAdmin && (
              <>
                                <form action={cancelExit.bind(null, slug, id)} className="inline">
                  <SubmitButton className="text-danger underline-offset-2 hover:underline">This was a mistake, undo it</SubmitButton>
                </form>
              </>
            )}
          </div>
        </div>
      )}

      <Tabs active={tab} tabs={visibleTabs.map((k) => ({ key: k, label: TAB_LABEL[k], href: `?tab=${k}` }))} />

      {tab === "profile" && (
        <div className="grid items-start gap-4 md:grid-cols-2">
          <StatStrip cols={isAdmin && canFees ? 3 : 2} className="mb-0 md:col-span-2">
            <Link href="?tab=academics"><Stat label="In school" value={att?.rate != null ? `${att.rate}%` : "—"} hint={att?.days ? `${att.absent} day${att.absent === 1 ? "" : "s"} absent` : "no register yet"} tone={att?.rate != null && att.rate < 85 ? "danger" : "default"} /></Link>
            {isAdmin && canFees && <Link href="?tab=fees"><Stat label="Owes" value={owes > 0 ? `GHS ${Math.round(owes / 100).toLocaleString("en-GB")}` : "Nothing"} hint="all terms" tone={owes > 0 ? "danger" : "default"} /></Link>}
            <Link href="?tab=performance"><Stat label="Marks" value="See" hint="this term" /></Link>
          </StatStrip>
          {s.medicalNotes && (
            <p className="rounded-lg bg-warning-soft px-4 py-3 text-[15px] md:col-span-2"><b className="text-warning">Health:</b> {s.medicalNotes}</p>
          )}
          <Card>
            <h2 className="text-[16px] font-semibold">Parents</h2>
            {gs.length === 0 && <p className="mt-2 text-[15px] text-muted-foreground">Nobody yet. Add one under “Second parent or emergency contact” below.</p>}
            <ul className="mt-1 divide-y divide-border">
              {gs.map((g) => (
                <li key={g.id} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="min-w-0">
                    {isAdmin ? <Link href={`/guardians/${g.id}`} className="block truncate text-[15.5px] font-medium text-primary">{g.name}</Link> : <span className="block truncate text-[15.5px] font-medium">{g.name}</span>}
                    <span className="block text-[13.5px] text-muted-foreground"><span className="capitalize">{g.relation}</span>{g.isPrimary && gs.length > 1 ? " · main contact" : ""}{g.contactPref === "phone" ? " · prefers a call" : g.contactPref === "sms" ? " · prefers SMS" : ""}</span>
                  </span>
                  <a href={`tel:${g.phone.replace(/\s/g, "")}`} className={btnGhostCls + " shrink-0"} data-nums=""><Phone size={15} /> {g.phone}</a>
                </li>
              ))}
            </ul>
            {(s.emergencyName || s.emergencyPhone) && <p className="border-t border-border pt-2.5 text-[14.5px]"><span className="text-muted-foreground">If nobody answers:</span> {[s.emergencyName, s.emergencyPhone].filter(Boolean).join(", ")}</p>}
          </Card>
          <Card>
            <h2 className="text-[16px] font-semibold">About {s.firstName}</h2>
            <Facts missing={isAdmin ? "Add them below when you have them." : null} rows={[
              ["Date of birth", s.dob ? fmtDate(s.dob, { year: true }) : null], ["Boy or girl", s.sex === "male" ? "Boy" : s.sex === "female" ? "Girl" : null],
              ["Room", room?.name ?? undefined], ["Joined", fmtDate(s.admittedOn ?? s.createdAt, { year: true })],
              ["Blood group", s.bloodGroup], ["Address", s.address], ["Hometown", s.hometown], ["Nationality", s.nationality], ["Religion", s.religion], ["Previous school", s.previousSchool],
            ].filter(([l, v]) => l !== "Room" || v) as [string, React.ReactNode][]} />
          </Card>
          {isAdmin && (
            <MoreDetails slug={slug} s={s} photoUrl={photoUrl} hasGuardian={gs.length > 0} login={s.userId ? login?.username ?? login?.email ?? null : null} />
          )}
        </div>
      )}

      {tab === "academics" && <Panel what="the school record" rows={6}><SchoolLife schoolId={school.id} studentId={id} today={schoolToday(school)} /></Panel>}

      {tab === "performance" && (
        <>
          {viewing && <TermPicker className="mb-4" terms={await pickerTerms(school.id, viewing.id)} active={viewing.id} />}
          <Panel key={viewing?.id} what="the marks" rows={8}>
            <PerformanceTab schoolId={school.id} studentId={id} classId={viewing ? await classDuring(school.id, id, viewing) : null} termId={viewing?.id} label={viewing ? `${viewing.name}, ${viewing.year.name}` : ""} />
          </Panel>
        </>
      )}

      {tab === "documents" && (
        <DocumentsTab slug={slug} schoolId={school.id} studentId={id} isAdmin={isAdmin} />
      )}

      {tab === "fees" && (
        <FeesTab slug={slug} schoolId={school.id} studentId={id}
          paymentNote={s.paymentNote} isAdmin={isAdmin} />
      )}
    </div>
  );
}

type S = typeof students.$inferSelect;

const Group = Fold;
const SaveBtn = () => <SubmitButton className={btnGhostCls + " sm:col-span-2 mt-1"} pendingText="Saving…">Save</SubmitButton>;

/** Everything the one-screen Add form left out, folded away. Each group is
 *  its own form and writes only its own fields (updateStudentDetails). */
function MoreDetails({ slug, s, photoUrl, hasGuardian, login }: {
  slug: string; s: S; photoUrl: string | null; hasGuardian: boolean; login: string | null;
}) {
  const save = updateStudentDetails.bind(null, slug, s.id);
  return (
    <Card className="md:col-span-2">
      <h2 className="text-[16px] font-semibold">Add or change details</h2>
      <div className="mt-1">
        <Group title="Student login" hint={login ?? "Not made yet"}>
          <div className="flex items-center justify-between gap-3 text-[15px]">{login ? <><span className="break-all">{login}</span><ResetPasswordButton slug={slug} kind="student" id={s.id} /></> : <><span className="text-muted-foreground">{s.firstName} can then see homework and results.</span><IssueLoginButton slug={slug} kind="student" id={s.id} /></>}</div>
        </Group>
        <Group title="Birth, ID and address">
          <form action={save} className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <Field label="Date of birth"><input name="dob" type="date" defaultValue={s.dob ?? ""} className={inputCls} /></Field>
            <Field label="National ID / birth cert no"><input name="idNumber" defaultValue={s.idNumber ?? ""} placeholder="GHA-XXXXXXXXX-X" className={inputCls} /></Field>
            <Field label="Other names"><input name="otherNames" defaultValue={s.otherNames ?? ""} className={inputCls} /></Field>
            <Field label="Day student / Boarder">
              <select name="attendance" defaultValue={s.boarding ? "boarder" : "day"} className={inputCls}>
                <option value="day">Day student</option><option value="boarder">Boarder</option>
              </select>
            </Field>
            <Field label="Place of birth"><input name="placeOfBirth" defaultValue={s.placeOfBirth ?? ""} className={inputCls} /></Field>
            <Field label="Nationality"><input name="nationality" defaultValue={s.nationality ?? ""} placeholder="Ghanaian" className={inputCls} /></Field>
            <Field label="Hometown"><input name="hometown" defaultValue={s.hometown ?? ""} className={inputCls} /></Field>
            <Field label="Religion"><input name="religion" defaultValue={s.religion ?? ""} className={inputCls} /></Field>
            <div className="sm:col-span-2"><Field label="Residential address"><input name="address" defaultValue={s.address ?? ""} className={inputCls} /></Field></div>
            <SaveBtn />
          </form>
        </Group>
        <Group title="Health">
          <form action={save} className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <Field label="Blood group">
              <select name="bloodGroup" defaultValue={s.bloodGroup ?? ""} className={inputCls}>
                <option value="">Unknown</option>
                {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((g) => <option key={g}>{g}</option>)}
              </select>
            </Field>
            <div />
            <div className="sm:col-span-2">
              <Field label="Allergies, conditions, medicine (the class teacher sees this)">
                <textarea name="medicalNotes" rows={3} defaultValue={s.medicalNotes ?? ""}
                  placeholder="e.g. Asthmatic — inhaler in school bag. No groundnuts." className={inputCls} />
              </Field>
            </div>
            <SaveBtn />
          </form>
        </Group>
        <Group title="Previous school">
          <form action={save} className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field label="Previous school & last grade completed">
                <input name="previousSchool" defaultValue={s.previousSchool ?? ""} placeholder="Sunrise Academy — completed B3" className={inputCls} />
              </Field>
            </div>
            <SaveBtn />
          </form>
        </Group>
        <Group title="Photo">
          <PhotoUploader slug={slug} studentId={s.id} enabled={r2Enabled} currentUrl={photoUrl} initials={`${s.firstName[0]}${s.lastName[0]}`} />
        </Group>
        <Group title="Documents">
          <p className="mb-3 text-[13.5px] text-muted-foreground">
            Birth certificate, immunization card, past reports. Everything filed so far is on the{" "}
            <Link href="?tab=documents" className="font-medium text-primary">Papers tab</Link>.
          </p>
          {r2Enabled
            ? <DocumentUploader slug={slug} studentId={s.id} />
            : <p className="text-sm text-muted-foreground">Uploads are not switched on yet. Record paper originals below.</p>}
          <form action={addStudentItem.bind(null, slug, s.id)} className="mt-4 grid grid-cols-1 gap-2.5 border-t border-border pt-4 sm:grid-cols-2">
            <p className="sm:col-span-2 text-[13px] font-semibold">School items they are holding</p>
            <Field label="Item"><input name="itemName" placeholder="Birth certificate (original)" className={inputCls} /></Field>
            <Field label="Kept at (be precise)"><input name="location" placeholder="Office cabinet A · folder 12" className={inputCls} /></Field>
            <Field label="Received from"><input name="receivedFrom" className={inputCls} /></Field>
            <Field label="Note"><input name="note" className={inputCls} /></Field>
            <SubmitButton className={btnGhostCls + " sm:col-span-2 mt-1"} pendingText="Saving…">Record item</SubmitButton>
          </form>
        </Group>
        <Group title="Second parent or emergency contact">
          <form action={addGuardianToStudent.bind(null, slug, s.id)} className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <p className="sm:col-span-2 text-[13px] font-semibold">{hasGuardian ? "Another parent or guardian" : "Parent or guardian"}</p>
            <Field label="Full name"><input name="name" required className={inputCls} /></Field>
            <Field label="Phone (reuses an existing parent)"><input name="phone" required className={inputCls} /></Field>
            <Field label="Who">
              <select name="relation" className={inputCls}>
                {["parent", "mother", "father", "grandparent", "aunt", "uncle", "sibling", "other"]
                  .map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </Field>
            <Field label="How to reach them">
              <select name="contactPref" className={inputCls}>
                <option value="phone">Call them</option>
                <option value="sms">Send SMS</option>
                <option value="portal">They use the app</option>
              </select>
            </Field>
            <label className="sm:col-span-2 flex items-center gap-2 text-[14px]">
              <input type="checkbox" name="isPrimary" defaultChecked={!hasGuardian} /> Main contact for bills and pick-up
            </label>
            <SubmitButton className={btnGhostCls + " sm:col-span-2 mt-1"} pendingText="Saving…">Add guardian</SubmitButton>
          </form>
          <form action={save} className="mt-4 grid grid-cols-1 gap-2.5 border-t border-border pt-4 sm:grid-cols-2">
            <p className="sm:col-span-2 text-[13px] font-semibold">If no parent answers, call</p>
            <Field label="Name & relation"><input name="emergencyName" defaultValue={s.emergencyName ?? ""} placeholder="Uncle — Kwame Mensah" className={inputCls} /></Field>
            <Field label="Phone"><input name="emergencyPhone" defaultValue={s.emergencyPhone ?? ""} className={inputCls} /></Field>
            <SaveBtn />
          </form>
        </Group>
        <Group title="How this family pays">
          <form action={savePaymentNote.bind(null, slug, s.id)}>
            <Field label="How & where this family pays (kept on the student file)">
              <textarea name="paymentNote" rows={2} defaultValue={s.paymentNote ?? ""}
                placeholder="e.g. Father pays via MoMo 024 XXX XXXX, week 2 of term. Sibling discount approved by head."
                className={inputCls} />
            </Field>
            <SubmitButton className={btnGhostCls + " mt-2"} pendingText="Saving…">Save</SubmitButton>
          </form>
          <p className="mt-3 text-[13.5px] text-muted-foreground">
            Transport, scholarships and one-off adjustments are on the{" "}
            <Link href="?tab=fees" className="font-medium text-primary">Fees tab</Link>.
          </p>
        </Group>
      </div>
    </Card>
  );
}

/** All configured tests + exam for the current term, converted to their
 *  weights — the at-a-glance version of the printable record. */
async function PerformanceTab({ schoolId, studentId, classId, termId, label }: {
  schoolId: string; studentId: string; classId: string | null; termId?: string; label: string;
}) {
  const { getStructure } = await import("@/core/academics");
  const { skillRatings, skillDomains } = await import("@/db/schema");
  const S = await getStructure(schoolId);
  const cls = classId ? S.classById.get(classId) : null;
  if (!cls || !termId) {
    return <Card><p className="text-sm text-muted-foreground">This child was not in a class in {label || "any term"}, so there are no marks.</p></Card>;
  }
  const preschool = !!S.levelById.get(cls.levelId)?.preschool;
  const printable = `/students/${studentId}/performance/${termId}`;

  if (preschool) {
    const [rs, doms] = await Promise.all([
      db.select().from(skillRatings).where(and(
        eq(skillRatings.studentId, studentId), eq(skillRatings.termId, termId))),
      db.select().from(skillDomains).where(eq(skillDomains.schoolId, schoolId)),
    ]);
    const rateBy = new Map(rs.map((r) => [r.domainId, r.rating]));
    return (
      <Card>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">Skills</h2>
          <Link href={printable} className="text-[14px] font-medium text-primary">Open printable record →</Link>
        </div>
        <ul className="mt-2 divide-y divide-border text-sm">
          {doms.sort((a, b) => a.sortOrder - b.sortOrder).map((d) => (
            <li key={d.id} className="flex justify-between py-1.5">
              <span>{d.name}</span>
              <span className="font-medium capitalize">{rateBy.get(d.id) ?? "—"}</span>
            </li>
          ))}
        </ul>
      </Card>
    );
  }

  const { PerformanceTable } = await import("@/modules/assessment/performance-table");
  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">Every test and the exam</h2>
        <Link href={printable} className="text-[14px] font-medium text-primary">Open printable record →</Link>
      </div>
      <div className="mt-3">
        <PerformanceTable schoolId={schoolId} studentId={studentId} classId={cls.id} termId={termId} />
      </div>
    </Card>
  );
}

async function DocumentsTab({ slug, schoolId, studentId, isAdmin }: {
  slug: string; schoolId: string; studentId: string; isAdmin: boolean;
}) {
  const [files, items] = await Promise.all([
    db.select().from(studentFiles)
      .where(and(eq(studentFiles.schoolId, schoolId), eq(studentFiles.studentId, studentId)))
      .orderBy(desc(studentFiles.createdAt)),
    db.select().from(studentItems)
      .where(and(eq(studentItems.schoolId, schoolId), eq(studentItems.studentId, studentId)))
      .orderBy(desc(studentItems.receivedAt)),
  ]);
  const links = new Map<string, string>();
  if (r2Enabled) for (const f of files) links.set(f.id, await presignDownload(f.fileKey));

  return (
    <div className="space-y-5">
      <Card>
        <h2 className="text-[16px] font-semibold">Scans and photos</h2>
        <p className="mt-0.5 text-[14px] text-muted-foreground">
          Birth certificate, immunization card, past reports.
        </p>
        {files.length === 0
          ? <div className="mt-3"><Empty title="No documents yet"
              hint={r2Enabled ? "Upload the first document below." : "Uploads are not switched on yet. Record paper originals below."} /></div>
          : (
            <div className="mt-3">
              <DataTable head={["Document", "Type", "Added", "By", ""]}>
                {files.map((f) => (
                  <Tr key={f.id}>
                    <Td className="font-medium">{f.title}
                      {f.note && <p className="text-[13px] font-normal text-muted-foreground">{f.note}</p>}</Td>
                    <Td><Badge>{f.kind.replace(/_/g, " ")}</Badge></Td>
                    <Td className="whitespace-nowrap text-muted-foreground">{fmtDate(f.createdAt)}</Td>
                    <Td className="text-muted-foreground">{f.uploadedBy}</Td>
                    <Td>{links.has(f.id) &&
                      <a href={links.get(f.id)} target="_blank" className="text-[14px] font-medium text-primary">Open ↗</a>}</Td>
                  </Tr>
                ))}
              </DataTable>
            </div>
          )}
        {isAdmin && r2Enabled && (
          <div className="mt-4 border-t border-border pt-4">
            <DocumentUploader slug={slug} studentId={studentId} />
          </div>
        )}
      </Card>

      <Card>
        <h2 className="font-semibold">School items they are holding</h2>
        <p className="mt-0.5 text-[14px] text-muted-foreground">
          Originals the office is keeping, and where.
        </p>
        {items.length === 0
          ? <div className="mt-3"><Empty title="Nothing held"
              hint='e.g. "Birth certificate (original) — Office cabinet A, folder 12".' /></div>
          : (
            <div className="mt-3">
              <DataTable head={["Item", "Kept at", "Received", "Status", ""]}>
                {items.map((it) => (
                  <Tr key={it.id}>
                    <Td className="font-medium">{it.itemName}
                      {it.receivedFrom && <p className="text-[13px] font-normal text-muted-foreground">from {it.receivedFrom}</p>}</Td>
                    <Td>{it.location}</Td>
                    <Td className="whitespace-nowrap text-muted-foreground">
                      {fmtDate(it.receivedAt)} · {it.receivedBy}</Td>
                    <Td>{it.returnedAt
                      ? <Badge>returned {fmtDate(it.returnedAt)}</Badge>
                      : <Badge tone="brand">in custody</Badge>}</Td>
                    <Td>
                      {isAdmin && !it.returnedAt && (
                        <form action={returnStudentItem.bind(null, slug, studentId, it.id)}
                          className="flex items-center gap-1">
                          <input name="returnedTo" placeholder="returned to…"
                            className="w-28 rounded-md border border-border px-2 py-1 text-[13px]" />
                          <SubmitButton className="rounded border border-border px-2 py-1 text-[13px] hover:bg-muted">Return</SubmitButton>
                        </form>
                      )}
                    </Td>
                  </Tr>
                ))}
              </DataTable>
            </div>
          )}
        {isAdmin && (
          <form action={addStudentItem.bind(null, slug, studentId)}
            className="mt-4 grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-2">
            <Field label="Item"><input name="itemName" required placeholder="Birth certificate (original)" className={inputCls} /></Field>
            <Field label="Kept at (be precise)"><input name="location" required placeholder="Office cabinet A · folder 12" className={inputCls} /></Field>
            <Field label="Received from"><input name="receivedFrom" placeholder="Mother — Akosua Mensah" className={inputCls} /></Field>
            <Field label="Note"><input name="note" className={inputCls} /></Field>
            <SubmitButton className={btnGhostCls + " sm:col-span-2"}>Record item</SubmitButton>
          </form>
        )}
      </Card>
    </div>
  );
}

async function FeesTab({ slug, schoolId, studentId, paymentNote, isAdmin }: {
  slug: string; schoolId: string; studentId: string; paymentNote: string | null; isAdmin: boolean;
}) {
  return (
    <div className="space-y-5">
      <Panel what="the account" rows={6}><Account schoolId={schoolId} studentId={studentId} /></Panel>
      <Card>
        <h2 className="font-semibold">How this family pays</h2>
        <p className="mt-0.5 text-[14px] text-muted-foreground">
          A note for the office, so the next cashier knows too.
        </p>
        {isAdmin ? (
          <form action={savePaymentNote.bind(null, slug, studentId)} className="mt-3">
            <textarea name="paymentNote" rows={2} defaultValue={paymentNote ?? ""}
              placeholder='e.g. "Father pays via MoMo 024 XXX XXXX, usually week 2 of term. Backup: GCB Adum branch, standing order."'
              className={inputCls} />
            <SubmitButton className={btnGhostCls + " mt-2"} pendingText="Saving…">Save</SubmitButton>
          </form>
        ) : (
          <p className="mt-2 text-sm">{paymentNote ?? "—"}</p>
        )}
      </Card>

      {isAdmin && <FeeArrangements slug={slug} schoolId={schoolId} studentId={studentId} />}

    </div>
  );
}

/** Fee assignment inputs for THIS child: transport flag, scholarships,
 *  one-off adjustments — the office's levers, all with a paper trail. */
async function FeeArrangements({ slug, schoolId, studentId }: {
  slug: string; schoolId: string; studentId: string;
}) {
  const { scholarships, studentScholarships, feeAdjustments } = await import("@/db/schema");
  const { setTransportRider, grantScholarship, revokeScholarship, addAdjustment } =
    await import("../../fees/actions");
  const [[s], schols, mine, adjs] = await Promise.all([
    db.select({ transportRider: students.transportRider }).from(students).where(eq(students.id, studentId)),
    db.select().from(scholarships).where(and(eq(scholarships.schoolId, schoolId), eq(scholarships.active, true))),
    db.select().from(studentScholarships).where(and(
      eq(studentScholarships.schoolId, schoolId), eq(studentScholarships.studentId, studentId))),
    db.select().from(feeAdjustments).where(and(
      eq(feeAdjustments.schoolId, schoolId), eq(feeAdjustments.studentId, studentId)))
      .orderBy(desc(feeAdjustments.createdAt)).limit(6),
  ]);
  const mineIds = new Set(mine.map((m) => m.scholarshipId));

  return (
    <Card>
      <h2 className="font-semibold">Fee arrangement for this child</h2>
      <form action={setTransportRider.bind(null, slug, studentId)} className="mt-2.5 flex items-center gap-3">
        <label className="flex items-center gap-1.5 text-[13.5px]">
          <input type="checkbox" name="rider" defaultChecked={s?.transportRider} />
          Uses school transport (transport fees apply)
        </label>
        <SubmitButton className={btnGhostCls + " px-2.5 py-1 text-[12.5px]"} pendingText="…">Save</SubmitButton>
      </form>

      <div className="mt-3 border-t border-border pt-3">
        <p className="text-[13px] font-semibold">Scholarships &amp; discounts</p>
        <ul className="mt-1.5 space-y-1 text-[13px]">
          {mine.map((m) => {
            const sc = schols.find((x) => x.id === m.scholarshipId);
            return (
              <li key={m.scholarshipId} className="flex items-center justify-between gap-2">
                <span>{sc?.name ?? "—"}
                  <span className="ml-2 text-[11.5px] text-muted-foreground">granted by {m.grantedBy}{m.note ? ` · ${m.note}` : ""}</span>
                </span>
                <SubmitButton formAction={revokeScholarship.bind(null, slug, studentId, m.scholarshipId)}
                  className="text-[11.5px] text-danger underline-offset-2 hover:underline" pendingText="…">remove</SubmitButton>
              </li>
            );
          })}
          {!mine.length && <li className="text-muted-foreground">None.</li>}
        </ul>
        {schols.some((sc) => !mineIds.has(sc.id)) && (
          <form action={grantScholarship.bind(null, slug, studentId)} className="mt-2 flex flex-wrap items-end gap-2">
            <select name="scholarshipId" className={inputCls + " sm:w-48"}>
              {schols.filter((sc) => !mineIds.has(sc.id)).map((sc) => (
                <option key={sc.id} value={sc.id}>{sc.name}</option>
              ))}
            </select>
            <input name="note" placeholder="note (why)" className={inputCls + " sm:w-40"} />
            <SubmitButton className={btnGhostCls} pendingText="…">Grant</SubmitButton>
          </form>
        )}
      </div>

      <div className="mt-3 border-t border-border pt-3">
        <p className="text-[13px] font-semibold">One-off adjustment</p>
        <p className="text-[12px] text-muted-foreground">
          Positive bills more (a fine, a lost book); negative waives. Applies to this term&apos;s
          bill — instantly if it&apos;s already issued.
        </p>
        <form action={addAdjustment.bind(null, slug, studentId)} className="mt-2 flex flex-wrap items-end gap-2">
          <input name="amountGhs" type="number" step="0.01" required placeholder="±GHS" className={inputCls + " !w-28 sm:w-24"} />
          <input name="reason" required placeholder="reason (required)" className={inputCls + " sm:w-56"} />
          <SubmitButton className={btnGhostCls} pendingText="…">Apply</SubmitButton>
        </form>
        {adjs.length > 0 && (
          <ul className="mt-2 space-y-0.5 text-[12px] text-muted-foreground" data-nums="">
            {adjs.map((a) => (
              <li key={a.id}>{fmtDate(a.createdAt)} · {ghs(a.amountPesewas)} · {a.reason} · by {a.createdBy}</li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
