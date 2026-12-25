import { PersonHeader } from "@/ui/person";
import { ConfirmButton } from "@/ui/confirm";
import { childNames } from "@/core/find-child";
import { balancesFor } from "@/modules/fees/engine";
import Link from "next/link";
import { and, eq, inArray, ne } from "drizzle-orm";
import { notFound } from "next/navigation";
import { Phone, MessageSquare, MonitorSmartphone } from "lucide-react";
import { db } from "@/db";
import { guardians, students, studentGuardians, classes } from "@/db/schema";
import { requireSchool } from "@/core/school-context";
import { r2Enabled, presignDownload } from "@/lib/r2";
import { Sheet, SheetForm } from "@/ui/sheet";
import { Card, Field, Badge, Empty, inputCls, btnCls } from "@/ui/kit";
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
export default async function GuardianProfile({ params }: {
  params: Promise<{ school: string; id: string }>;
}) {
  const { school: slug, id } = await params;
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

  const [coGuardians, balances, names] = await Promise.all([
    kidIds.length
      ? db.selectDistinct({
          id: guardians.id, name: guardians.name, phone: guardians.phone,
          relation: guardians.relation, contactPref: guardians.contactPref,
        }).from(studentGuardians)
          .innerJoin(guardians, eq(studentGuardians.guardianId, guardians.id))
          .where(and(inArray(studentGuardians.studentId, kidIds), ne(guardians.id, id)))
      : [],
    balancesFor(school.id, kidIds),
    childNames(school.id),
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
          <Sheet id="edit" look="ghost" label="Change details" title="Change details" sub={g.name}>
            <SheetForm action={updateGuardian.bind(null, slug, id)} save="Save">
              <Field label="Full name"><input name="name" defaultValue={g.name} required className={inputCls} /></Field>
              <Field label="Phone"><input name="phone" type="tel" defaultValue={g.phone} required className={inputCls} /></Field>
              <Field label="How to reach them">
                <select name="contactPref" defaultValue={g.contactPref} className={inputCls}>
                  <option value="phone">Call them</option>
                  <option value="sms">Send SMS</option>
                  <option value="portal">They use the app</option>
                </select>
              </Field>
              <Field label="Relation">
                <select name="relation" defaultValue={g.relation} className={inputCls}>
                  {["parent", "mother", "father", "grandparent", "aunt", "uncle", "sibling", "other"]
                    .map((r) => <option key={r} value={r}>{r[0].toUpperCase() + r.slice(1)}</option>)}
                </select>
              </Field>
              <Field label="Email" optional><input name="email" type="email" defaultValue={g.email ?? ""} className={inputCls} /></Field>
              <Field label="Occupation" optional><input name="occupation" defaultValue={g.occupation ?? ""} className={inputCls} /></Field>
              <Field label="Office note" optional><input name="note" defaultValue={g.note ?? ""} placeholder="Call after 4pm, works night shift" className={inputCls} /></Field>
            </SheetForm>
          </Sheet>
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
          {kids.length === 0 && <div className="mt-3"><Empty title="No children linked yet" hint="Link the children this parent is responsible for." /></div>}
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
                    <ConfirmButton danger className="rounded border border-border min-h-10 px-3 text-[14px] text-danger hover:bg-muted" title={`Unlink ${k.firstName}?`} body={`${g.name} will no longer see ${k.firstName} or get messages about them. Nothing else is deleted.`} confirmLabel="Unlink">Unlink</ConfirmButton>
                  </form>
                </span>
              </li>
            ))}
          </ul>
          <Sheet id="link" look="link" label="Link another child" title={`Link a child to ${g.name}`} sub="The child must already be in the school.">
            <SheetForm action={linkChild.bind(null, slug, id)} save="Link child" pending="Linking…">
              <Field label="Which child?"><input name="child" list="children" required autoComplete="off" placeholder="Type the child's name" className={inputCls} /></Field>
            </SheetForm>
          </Sheet>
          <datalist id="children">{names.map((n) => <option key={n} value={n} />)}</datalist>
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

      </div>
    </div>
  );
}
