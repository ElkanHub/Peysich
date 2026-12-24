import { Fold, PersonHeader } from "@/ui/person";
import { balancesFor } from "@/modules/fees/engine";
import Link from "next/link";
import { and, eq, ilike, inArray, ne, or, sql } from "drizzle-orm";
import { notFound } from "next/navigation";
import { Phone, MessageSquare, MonitorSmartphone } from "lucide-react";
import { db } from "@/db";
import { guardians, students, studentGuardians, classes } from "@/db/schema";
import { requireSchool } from "@/core/school-context";
import { r2Enabled, presignDownload } from "@/lib/r2";
import { Card, Field, Badge, Empty, inputCls, btnCls, btnGhostCls } from "@/ui/kit";
import { IssueLoginButton, ResetPasswordButton } from "@/ui/issue-login";
import { updateGuardian, linkChild, unlinkChild, setPrimaryGuardian } from "../actions";
import { SubmitButton } from "@/ui/feedback";
import { ChannelsCard } from "@/messaging/channels-card";

const ghs = (p: number) => `GHS ${(p / 100).toLocaleString(undefined, { minimumFractionDigits: 2 })}`;
const PREF = {
  phone: { label: "Phone call", Icon: Phone, hint: "Prefers a call" },
  sms: { label: "SMS", Icon: MessageSquare, hint: "Prefers SMS" },
  portal: { label: "Portal", Icon: MonitorSmartphone, hint: "Uses the app" },
} as const;

/** GUARDIAN PROFILE — one family contact, all their children, the other
 *  guardians of those children, and exactly how to reach them. */
export default async function GuardianProfile({ params, searchParams }: {
  params: Promise<{ school: string; id: string }>;
  searchParams: Promise<{ find?: string }>;
}) {
  const { school: slug, id } = await params;
  const { find } = await searchParams;
  const { school } = await requireSchool(slug, ["admin"]);
  const [g] = await db.select().from(guardians)
    .where(and(eq(guardians.id, id), eq(guardians.schoolId, school.id)));
  if (!g) notFound();

  const kids = await db.select({
    id: students.id, firstName: students.firstName, lastName: students.lastName,
    admissionNo: students.admissionNo, status: students.status, photoUrl: students.photoUrl,
    className: classes.name, isPrimary: studentGuardians.isPrimary,
  }).from(studentGuardians)
    .innerJoin(students, eq(studentGuardians.studentId, students.id))
    .leftJoin(classes, eq(students.classId, classes.id))
    .where(eq(studentGuardians.guardianId, id))
    .orderBy(students.lastName, students.firstName);
  const kidIds = kids.map((k) => k.id);

  const [coGuardians, balances, candidates] = await Promise.all([
    kidIds.length
      ? db.selectDistinct({
          id: guardians.id, name: guardians.name, phone: guardians.phone,
          relation: guardians.relation, contactPref: guardians.contactPref,
        }).from(studentGuardians)
          .innerJoin(guardians, eq(studentGuardians.guardianId, guardians.id))
          .where(and(inArray(studentGuardians.studentId, kidIds), ne(guardians.id, id)))
      : [],
    balancesFor(school.id, kidIds),
    find
      ? db.select({
          id: students.id, firstName: students.firstName, lastName: students.lastName,
          admissionNo: students.admissionNo, className: classes.name,
        }).from(students).leftJoin(classes, eq(students.classId, classes.id))
          .where(and(eq(students.schoolId, school.id), eq(students.status, "active"),
            or(ilike(students.firstName, `%${find}%`), ilike(students.lastName, `%${find}%`),
              ilike(students.admissionNo, `%${find}%`))))
          .limit(8)
      : [],
  ]);
  const balByKid = balances; // the ledger: adding bills up would count a carried debt twice
  const totalBal = [...balances.values()].reduce((a, b) => a + Math.max(0, b), 0);
  const activeKids = kids.filter((k) => k.status === "active").length;
  const photo = new Map<string, string>();
  if (r2Enabled)
    await Promise.all(kids.filter((k) => k.photoUrl).map(async (k) =>
      photo.set(k.id, await presignDownload(k.photoUrl!))));
  const pref = PREF[(g.contactPref as keyof typeof PREF) ?? "phone"] ?? PREF.phone;

  return (
    <div className="max-w-3xl">
      <PersonHeader name={g.name} sub={<><span className="capitalize">{g.relation}</span>{g.occupation ? ` · ${g.occupation}` : ""}</>}
        note={g.note ? <p className="mt-0.5 text-[14px] text-warning">{g.note}</p> : undefined}
        actions={<>
          <a href={`tel:${g.phone.replace(/\s/g, "")}`} className={btnCls} data-nums=""><Phone size={16} /> Call {g.phone}</a>
          <span className="inline-flex items-center gap-1.5 px-1 text-[14.5px] text-muted-foreground"><pref.Icon size={15} /> {pref.hint}</span>
        </>} />

      {activeKids === 0 && kids.length > 0 && (
        <p className="mb-5 rounded-md bg-muted/60 px-3 py-2 text-[14px] text-muted-foreground">
          None of their children is in the school now. The record is kept.
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="md:col-span-2">
          <div className="flex items-baseline justify-between gap-3"><h2 className="text-[16px] font-semibold">Children</h2>
            {kids.length > 0 && <span className={`text-[15px] font-semibold ${totalBal > 0 ? "text-danger" : "text-success"}`} data-nums="">{totalBal > 0 ? `Owes ${ghs(totalBal)}` : "Fees are cleared"}</span>}</div>
          {kids.length === 0 && <div className="mt-3"><Empty title="No children linked yet" hint="Search below to link a child." /></div>}
          <ul className="mt-2 divide-y divide-border">
            {kids.map((k) => (
              <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <Link href={`/students/${k.id}`} className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-soft text-[12px] font-semibold text-primary">
                    {photo.has(k.id)
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={photo.get(k.id)} alt="" width={32} height={32} loading="lazy" className="h-full w-full object-cover" />
                      : `${k.firstName[0]}${k.lastName[0]}`}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-primary">{k.firstName} {k.lastName}</span>
                    <span className="block text-[13px] text-muted-foreground">
                      {k.admissionNo} · {k.className ?? "no class"}
                    </span>
                  </span>
                </Link>
                <span className="flex flex-wrap items-center gap-2">
                  {k.status !== "active" && <Badge>{k.status === "alumni" ? "finished" : "left"}</Badge>}
                  {(balByKid.get(k.id) ?? 0) > 0 &&
                    <span className="text-[13px] font-medium text-danger" data-nums="">{ghs(balByKid.get(k.id)!)} owing</span>}
                  {k.isPrimary
                    ? null
                    : <form action={setPrimaryGuardian.bind(null, slug, id, k.id)}>
                        <SubmitButton className="rounded border border-border min-h-10 px-3 text-[14px] hover:bg-muted">Make main contact</SubmitButton>
                      </form>}
                  <form action={unlinkChild.bind(null, slug, id, k.id)}>
                    <SubmitButton className="rounded border border-border min-h-10 px-3 text-[14px] text-danger hover:bg-muted">Unlink</SubmitButton>
                  </form>
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-1 border-t border-border"><Fold title="Link another child" open={!!find}>
          {/* link another child — also the fix for accidental duplicate parents */}
          <form className="flex items-end gap-2">
            <Field label="Child's name or admission number">
              <input name="find" defaultValue={find ?? ""} placeholder="Ama / ADM0012…" className={inputCls} />
            </Field>
            <SubmitButton className={btnGhostCls}>Search</SubmitButton>
          </form>
          {find && (
            <ul className="mt-2 space-y-1 text-sm">
              {candidates.filter((c) => !kidIds.includes(c.id)).map((c) => (
                <li key={c.id} className="flex items-center justify-between">
                  <span>{c.lastName}, {c.firstName}
                    <span className="ml-2 text-[13px] text-muted-foreground">{c.admissionNo} · {c.className ?? "no class"}</span></span>
                  <form action={linkChild.bind(null, slug, id, c.id)}>
                    <SubmitButton className="rounded border border-border min-h-10 px-3 text-[14px] font-medium text-primary hover:bg-muted">Link</SubmitButton>
                  </form>
                </li>
              ))}
              {candidates.filter((c) => !kidIds.includes(c.id)).length === 0 &&
                <li className="text-muted-foreground">No matching active students.</li>}
            </ul>
          )}
          </Fold></div>
        </Card>

        <div className="contents">
          <Card>
            <h2 className="font-semibold">Login</h2>
            <div className="mt-2.5 flex items-center justify-between text-sm">
              <span className="text-muted-foreground">{g.userId ? "They can sign in" : "Not made yet"}</span>
              {g.userId
                ? <span className="inline-flex items-center gap-2">
                                        <ResetPasswordButton slug={slug} kind="guardian" id={g.id} />
                  </span>
                : <IssueLoginButton slug={slug} kind="guardian" id={g.id} />}
            </div>
            {g.contactPref !== "portal" && g.userId && (
              <p className="mt-2 text-[13px] text-muted-foreground">
                They have a login but prefer not to use the app. Keep calling for anything urgent.
              </p>
            )}
          </Card>
          <ChannelsCard slug={slug} ownerKind="guardian" ownerId={g.id} back={`/guardians/${g.id}`} />
        </div>

        {coGuardians.length > 0 && <Card className="md:col-span-2">
          <h2 className="font-semibold">Other parents of these children</h2>
          {(
              <ul className="mt-2 divide-y divide-border">
                {coGuardians.map((c) => {
                  const p = PREF[(c.contactPref as keyof typeof PREF) ?? "phone"] ?? PREF.phone;
                  return (
                    <li key={c.id} className="flex items-center justify-between py-2">
                      <Link href={`/guardians/${c.id}`} className="text-sm font-medium text-primary">
                        {c.name} <span className="font-normal text-muted-foreground">· {c.relation}</span>
                      </Link>
                      <span className="flex items-center gap-2 text-[14px] text-muted-foreground">
                        <p.Icon size={13} /> {c.phone}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
        </Card>}
        <Card className="py-1 md:col-span-2"><Fold title="Change name, phone or how to reach them">
          <form action={updateGuardian.bind(null, slug, id)} className="mt-3 grid grid-cols-2 gap-3">
            <Field label="Full name"><input name="name" defaultValue={g.name} required className={inputCls} /></Field>
            <Field label="Phone"><input name="phone" defaultValue={g.phone} required className={inputCls} /></Field>
            <Field label="Email"><input name="email" type="email" defaultValue={g.email ?? ""} className={inputCls} /></Field>
            <Field label="Relation">
              <select name="relation" defaultValue={g.relation} className={inputCls}>
                {["parent", "mother", "father", "grandparent", "aunt", "uncle", "sibling", "other"]
                  .map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </Field>
            <Field label="Occupation"><input name="occupation" defaultValue={g.occupation ?? ""} className={inputCls} /></Field>
            <Field label="How to reach them">
              <select name="contactPref" defaultValue={g.contactPref} className={inputCls}>
                <option value="phone">Call them</option>
                <option value="sms">Send SMS</option>
                <option value="portal">They use the app</option>
              </select>
            </Field>
            <div className="col-span-2">
              <Field label="Office note">
                <input name="note" defaultValue={g.note ?? ""}
                  placeholder='e.g. "Call after 4pm — works night shift"' className={inputCls} />
              </Field>
            </div>
            <SubmitButton className={btnGhostCls + " col-span-2"} pendingText="Saving…">Save contact details</SubmitButton>
          </form>
        </Fold></Card>

      </div>
    </div>
  );
}
