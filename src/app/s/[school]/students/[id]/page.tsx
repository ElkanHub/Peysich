import { Phone } from "lucide-react";
import { childTerms } from "@/core/attendance-book";
import { balancesFor } from "@/modules/fees/engine";
import { fmtDate } from "@/lib/day";
import { Suspense } from "react";
import { EmergencyForm, LeaveForm, PlaceForm } from "./panels";
import { relationOptions } from "../student-form";
import { Facts, PersonHeader } from "@/ui/person";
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
import { Sheet, SheetForm } from "@/ui/sheet";
import { Card, DataTable, Field, Stat, StatStrip, Tabs, Tr, Td, Badge, Empty, RowList, SectionHead, Skeleton, inputCls, btnCls, btnGhostCls } from "@/ui/kit";
import { IssueLoginButton, ResetPasswordButton } from "@/ui/issue-login";
import { PhotoUploader, DocumentUploader } from "./uploaders";
import { addStudentItem, returnStudentItem, savePaymentNote, cancelExit, updateStudent, updateStudentDetails } from "./actions";
import { addGuardianToStudent } from "../../guardians/actions";
import { SubmitButton } from "@/ui/feedback";
import { ConfirmButton } from "@/ui/confirm";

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
  const allClasses = isAdmin ? await db.select({ id: classes.id, name: classes.name }).from(classes).where(eq(classes.schoolId, school.id)).orderBy(classes.name) : [];

  return (
    <div className="max-w-3xl">
      <PersonHeader name={[s.firstName, s.otherNames, s.lastName].filter(Boolean).join(" ")} photoUrl={photoUrl}
        sub={<>{s.status === "active" ? cls?.name ?? "No class yet" : s.status === "alumni" ? "Finished school" : "Left the school"} · <span data-nums="">{s.admissionNo}</span>{s.boarding ? " · Boarder" : ""}</>}
        actions={<>
          {isAdmin && canFees && <Link href={`/fees?q=${encodeURIComponent(`${s.firstName} ${s.lastName}`)}`} className={btnCls}>Record payment</Link>}
          {first && <a href={`tel:${first.phone.replace(/\s/g, "")}`} className={btnGhostCls}><Phone size={16} /> Call {first.relation === "mother" || first.relation === "father" ? first.relation : "parent"}</a>}
        </>}
        more={<>
          {isAdmin && (
            <Sheet id="edit" look="menu" label="Name, class and number" title="Name, class and number" sub={`${s.firstName} ${s.lastName}`}>
              <SheetForm action={updateStudent.bind(null, slug, id)} save="Save">
                <Field label="First name"><input name="firstName" required defaultValue={s.firstName} className={inputCls} /></Field>
                <Field label="Last name"><input name="lastName" required defaultValue={s.lastName} className={inputCls} /></Field>
                <Field label="Other names" optional><input name="otherNames" defaultValue={s.otherNames ?? ""} className={inputCls} /></Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Boy or girl"><select name="sex" defaultValue={s.sex} className={inputCls}><option value="male">Boy</option><option value="female">Girl</option></select></Field>
                  <Field label="Class"><select name="classId" defaultValue={s.classId ?? ""} className={inputCls}><option value="">No class</option>{allClasses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
                  <Field label="Admission number"><input name="admissionNo" defaultValue={s.admissionNo} className={inputCls} /></Field>
                  <Field label="Joined on"><input name="admittedOn" type="date" defaultValue={s.admittedOn ?? ""} className={inputCls} /></Field>
                </div>
                <Field label="Day student or boarder"><select name="attendance" defaultValue={s.boarding ? "boarder" : "day"} className={inputCls}><option value="day">Day student</option><option value="boarder">Boarder</option></select></Field>
              </SheetForm>
            </Sheet>
          )}
          {s.status === "active" && (
            <Sheet id="emergency" look="menu" label="Emergency: tell the parents" title="Emergency" sub={`Tell ${s.firstName}'s parents now. Choose what has happened.`}>
              <Suspense fallback={<Skeleton className="h-64" />}><EmergencyForm slug={slug} school={school} s={s} parents={gs} /></Suspense>
            </Sheet>
          )}
          {isAdmin && (
            <Sheet id="enroll" look="menu" label={s.status === "active" ? "Change class or year" : "Bring back to school"} title={s.status === "active" ? "Change class or year" : `Bring ${s.firstName} back`} sub={`${s.firstName} ${s.lastName}`}>
              <Suspense fallback={<Skeleton className="h-64" />}><PlaceForm slug={slug} school={school} s={s} /></Suspense>
            </Sheet>
          )}
          {isAdmin && s.status === "active" && (
            <Sheet id="exit" look="menu" className="text-danger" label="Leaving the school" title={`${s.firstName} is leaving`} sub="Nothing is deleted.">
              <Suspense fallback={<Skeleton className="h-64" />}><LeaveForm slug={slug} school={school} s={s} /></Suspense>
            </Sheet>
          )}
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
            {gs.length === 0 && <p className="mt-2 text-[15px] text-muted-foreground">Nobody yet.</p>}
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
            {isAdmin && (
              <Sheet id="parent" look="link" label="Add a parent" title={`Add a parent for ${s.firstName}`}>
                <SheetForm action={addGuardianToStudent.bind(null, slug, s.id)} save="Add parent" pending="Adding…">
                  <Field label="Full name"><input name="name" required className={inputCls} /></Field>
                  <Field label="Phone"><input name="phone" type="tel" required className={inputCls} /></Field>
                  <p className="-mt-2 text-[14px] text-muted-foreground">If the phone is already on file, the same parent is used.</p>
                  <Field label="Who"><select name="relation" className={inputCls}>{relationOptions}</select></Field>
                  <Field label="How to reach them">
                    <select name="contactPref" className={inputCls}>
                      <option value="phone">Call them</option>
                      <option value="sms">Send SMS</option>
                      <option value="portal">They use the app</option>
                    </select>
                  </Field>
                  <label className="flex min-h-11 items-center gap-2.5 text-[15.5px]"><input type="checkbox" name="isPrimary" defaultChecked={gs.length === 0} /> Main contact for bills and pick-up</label>
                </SheetForm>
              </Sheet>
            )}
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
            <MoreDetails slug={slug} s={s} photoUrl={photoUrl} login={s.userId ? login?.username ?? login?.email ?? null : null} />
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

/** What the one-screen Add form left out: a row each, saying what is there now.
 *  Each panel writes only its own fields (updateStudentDetails). */
function MoreDetails({ slug, s, photoUrl, login }: { slug: string; s: S; photoUrl: string | null; login: string | null }) {
  const save = updateStudentDetails.bind(null, slug, s.id);
  const say = (...v: (string | null)[]) => v.filter(Boolean).join(", ") || "Not filled in";
  return (
    <div className="md:col-span-2">
      <SectionHead title="Add or change details" className="mt-2" />
      <RowList>
        <Sheet id="birth" look="row" rowTitle="Birth, ID and address" rowSub={say(s.dob && fmtDate(s.dob, { year: true }), s.address)} title="Birth, ID and address">
          <SheetForm action={save} save="Save">
            <Field label="Date of birth"><input name="dob" type="date" defaultValue={s.dob ?? ""} className={inputCls} /></Field>
            <Field label="Address"><input name="address" defaultValue={s.address ?? ""} className={inputCls} /></Field>
            <Field label="National ID or birth certificate number"><input name="idNumber" defaultValue={s.idNumber ?? ""} placeholder="GHA-XXXXXXXXX-X" className={inputCls} /></Field>
            <Field label="Place of birth"><input name="placeOfBirth" defaultValue={s.placeOfBirth ?? ""} className={inputCls} /></Field>
            <Field label="Nationality"><input name="nationality" defaultValue={s.nationality ?? ""} placeholder="Ghanaian" className={inputCls} /></Field>
            <Field label="Hometown"><input name="hometown" defaultValue={s.hometown ?? ""} className={inputCls} /></Field>
            <Field label="Religion"><input name="religion" defaultValue={s.religion ?? ""} className={inputCls} /></Field>
            <Field label="School before this one"><input name="previousSchool" defaultValue={s.previousSchool ?? ""} placeholder="Sunrise Academy, finished Basic 3" className={inputCls} /></Field>
          </SheetForm>
        </Sheet>
        <Sheet id="health" look="row" rowTitle="Health" rowSub={say(s.medicalNotes, s.bloodGroup && `Blood group ${s.bloodGroup}`)} title="Health">
          <SheetForm action={save} save="Save">
            <Field label="Allergies, conditions, medicine"><textarea name="medicalNotes" rows={4} defaultValue={s.medicalNotes ?? ""} placeholder="Asthmatic, inhaler in school bag. No groundnuts." className={inputCls} /></Field>
            <p className="-mt-2 text-[14px] text-muted-foreground">Their teachers see this.</p>
            <Field label="Blood group">
              <select name="bloodGroup" defaultValue={s.bloodGroup ?? ""} className={inputCls}>
                <option value="">Not known</option>
                {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((g) => <option key={g}>{g}</option>)}
              </select>
            </Field>
          </SheetForm>
        </Sheet>
        <Sheet id="nobody" look="row" rowTitle="If no parent answers" rowSub={say(s.emergencyName, s.emergencyPhone)} title="If no parent answers, call">
          <SheetForm action={save} save="Save">
            <Field label="Name"><input name="emergencyName" defaultValue={s.emergencyName ?? ""} placeholder="Kwame Mensah, uncle" className={inputCls} /></Field>
            <Field label="Phone"><input name="emergencyPhone" type="tel" defaultValue={s.emergencyPhone ?? ""} className={inputCls} /></Field>
          </SheetForm>
        </Sheet>
        <Sheet id="photo" look="row" rowTitle="Photo" rowSub={photoUrl ? "Added" : "Not added yet"} title={`${s.firstName}'s photo`}>
          <PhotoUploader slug={slug} studentId={s.id} enabled={r2Enabled} currentUrl={photoUrl} initials={`${s.firstName[0]}${s.lastName[0]}`} />
        </Sheet>
        <Sheet id="login" look="row" rowTitle="Their own login" rowSub={login ?? "Not made yet"} title={`${s.firstName}'s login`} sub="To see homework and results.">
          {login ? <><p className="text-[15.5px]">They sign in as <b className="selectable break-all">{login}</b></p><ResetPasswordButton slug={slug} kind="student" id={s.id} /></> : <IssueLoginButton slug={slug} kind="student" id={s.id} />}
        </Sheet>
      </RowList>
    </div>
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
              hint={r2Enabled ? "Add the first one." : "Uploads are not switched on yet. Record the paper originals below."} /></div>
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
          <div className="mt-3"><Sheet id="scan" look="ghost" hold label="Add a scan or photo" title="Add a scan or photo"><DocumentUploader slug={slug} studentId={studentId} /></Sheet></div>
        )}
      </Card>

      <Card>
        <h2 className="font-semibold">School items they are holding</h2>
        <p className="mt-0.5 text-[14px] text-muted-foreground">
          Originals the office is keeping, and where.
        </p>
        {items.length === 0
          ? <div className="mt-3"><Empty title="Nothing held"
              hint='Record a paper the office is keeping and where it is.' /></div>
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
                      : <Badge tone="brand">in the office</Badge>}</Td>
                    <Td>
                      {isAdmin && !it.returnedAt && (
                        <Sheet id={`return-${it.id}`} look="link" label="Give back" title={`Give back: ${it.itemName}`}>
                          <SheetForm action={returnStudentItem.bind(null, slug, studentId, it.id)} save="Given back">
                            <Field label="Who took it?"><input name="returnedTo" placeholder="Mother, Akosua Mensah" className={inputCls} /></Field>
                          </SheetForm>
                        </Sheet>
                      )}
                    </Td>
                  </Tr>
                ))}
              </DataTable>
            </div>
          )}
        {isAdmin && (
          <div className="mt-3"><Sheet id="item" look="ghost" label="Record a paper we are keeping" title="Record a paper we are keeping">
            <SheetForm action={addStudentItem.bind(null, slug, studentId)} save="Record it">
              <Field label="What is it?"><input name="itemName" required placeholder="Birth certificate, original" className={inputCls} /></Field>
              <Field label="Where is it kept?"><input name="location" required placeholder="Office cabinet A, folder 12" className={inputCls} /></Field>
              <Field label="Who gave it?" optional><input name="receivedFrom" className={inputCls} /></Field>
              <Field label="Note" optional><input name="note" className={inputCls} /></Field>
            </SheetForm>
          </Sheet></div>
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
          <>
            <p className={`mt-2 whitespace-pre-wrap text-[15px] ${paymentNote ? "" : "text-muted-foreground"}`}>{paymentNote || "Nothing written yet."}</p>
            <Sheet id="pays" look="link" label={paymentNote ? "Change the note" : "Write a note"} title="How this family pays">
              <SheetForm action={savePaymentNote.bind(null, slug, studentId)} save="Save">
                <Field label="How, when and from which number"><textarea name="paymentNote" rows={5} defaultValue={paymentNote ?? ""} placeholder="Father pays by MoMo from 024 XXX XXXX, usually week 2 of term." className={inputCls} /></Field>
              </SheetForm>
            </Sheet>
          </>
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
      <h2 className="text-[16px] font-semibold">What is different for this child</h2>
      <div className="mt-1 divide-y divide-border">
        <div className="flex min-h-14 items-center justify-between gap-3 py-2">
          <span><span className="block text-[15px] font-medium">School bus</span><span className="block text-[13.5px] text-muted-foreground">{s?.transportRider ? "Rides it and is billed for it" : "Does not ride it"}</span></span>
          <form action={setTransportRider.bind(null, slug, studentId)}>
            {!s?.transportRider && <input type="hidden" name="rider" value="on" />}
            <SubmitButton className={btnGhostCls} pendingText="Saving…">{s?.transportRider ? "Stop billing the bus" : "Bill the bus"}</SubmitButton>
          </form>
        </div>
        {mine.map((m) => (
          <div key={m.scholarshipId} className="flex min-h-14 items-center justify-between gap-3 py-2">
            <span><span className="block text-[15px] font-medium">{schols.find((x) => x.id === m.scholarshipId)?.name ?? "Discount"}</span><span className="block text-[13.5px] text-muted-foreground">Given by {m.grantedBy}{m.note ? `. ${m.note}` : ""}</span></span>
            <form action={revokeScholarship.bind(null, slug, studentId, m.scholarshipId)}><ConfirmButton danger className={btnGhostCls + " text-danger"} title="Take this discount away?" body="The child pays the full amount on bills made from now on." confirmLabel="Take it away">Remove</ConfirmButton></form>
          </div>
        ))}
        {adjs.map((a) => (
          <div key={a.id} className="flex min-h-14 items-center justify-between gap-3 py-2" data-nums="">
            <span className="min-w-0"><span className="block text-[15px] font-medium">{a.reason}</span><span className="block text-[13.5px] text-muted-foreground">{fmtDate(a.createdAt)}, by {a.createdBy}</span></span>
            <span className={`shrink-0 text-[15px] font-semibold ${a.amountPesewas < 0 ? "text-success" : ""}`}>{a.amountPesewas < 0 ? `${ghs(-a.amountPesewas)} off` : `${ghs(a.amountPesewas)} more`}</span>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {schols.some((sc) => !mineIds.has(sc.id)) && (
          <Sheet id="discount" look="ghost" label="Give a discount" title="Give a scholarship or discount">
            <SheetForm action={grantScholarship.bind(null, slug, studentId)} save="Give it">
              <Field label="Which one?"><select name="scholarshipId" className={inputCls}>{schols.filter((sc) => !mineIds.has(sc.id)).map((sc) => <option key={sc.id} value={sc.id}>{sc.name}</option>)}</select></Field>
              <Field label="Why" optional><input name="note" className={inputCls} /></Field>
            </SheetForm>
          </Sheet>
        )}
        <Sheet id="adjust" look="ghost" label="Add or take off an amount" title="Add or take off an amount" sub="It changes this term's bill at once.">
          <SheetForm action={addAdjustment.bind(null, slug, studentId)} save="Save">
            <div className="grid grid-cols-2 gap-2">
              {[["off", "Take off"], ["on", "Add"]].map(([v, l]) => (
                <label key={v} className="flex min-h-12 cursor-pointer items-center justify-center rounded-lg border border-border text-[15.5px] font-medium has-[:checked]:border-primary has-[:checked]:bg-brand-soft has-[:checked]:text-primary has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-primary"><input type="radio" name="way" value={v} required className="sr-only" />{l}</label>
              ))}
            </div>
            <Field label="How much, in GHS"><input name="amountGhs" type="number" step="0.01" min="0.01" required inputMode="decimal" className={inputCls + " !w-40"} /></Field>
            <Field label="Why"><input name="reason" required placeholder="Lost library book" className={inputCls} /></Field>
          </SheetForm>
        </Sheet>
      </div>
    </Card>
  );
}
