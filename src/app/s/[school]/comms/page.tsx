import { cn } from "@/lib/utils";
import { fmtDate, fmtTime } from "@/lib/day";
import { SoftLink } from "@/ui/soft-link";
import { schoolNow } from "@/core/clock";
import { eq, desc, sql, and, inArray, lte } from "drizzle-orm";
import { Megaphone, CalendarDays, MessageSquareText, Mail, CheckCircle2 } from "lucide-react";
import { db } from "@/db";
import { announcements, announcementAcks, events, classes, outbox, guardians, messages } from "@/db/schema";
import { requireModule } from "@/core/school-context";
import { getParentChildren, getStudentSelf } from "@/core/portal";
import { postAnnouncement, createEvent, sendBlast, acknowledgeOne, remindRest } from "./actions";
import { Card, Field, PageHeader, Empty, inputCls, btnCls } from "@/ui/kit";
import { SubmitButton } from "@/ui/feedback";
import { BlastForm } from "./blast-form";
import { parentReach, readers } from "@/messaging/messages";
import { ConfirmButton } from "@/ui/confirm";

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** One place for everything the school says: announcements (wine accent),
 *  events (calendar block) and blasts (SMS/email, admin only) — each shaped
 *  differently so a glance tells you what you're looking at. */
export default async function Comms({ params, searchParams }: {
  params: Promise<{ school: string }>; searchParams: Promise<{ text?: string; write?: string }>;
}) {
  const { text, write: asked } = await searchParams; // a message written for them elsewhere (the term plan)
  const { school: slug } = await params;
  const { school, user } = await requireModule(slug, "comms");
  const [anns, evts, cls, blasts, myAcks] = await Promise.all([
    db.select().from(announcements).where(eq(announcements.schoolId, school.id))
      .orderBy(desc(announcements.createdAt)).limit(15),
    // events that have happened, newest first; the ones ahead are on the calendar and Home
    db.select().from(events).where(and(eq(events.schoolId, school.id), lte(events.startsAt, new Date(+schoolNow(school) + 14 * 86400000))))
      .orderBy(desc(events.startsAt)).limit(10),
    db.select().from(classes).where(eq(classes.schoolId, school.id)),
    ["admin", "platform_admin"].includes(user.role)
      ? db.select({
          body: outbox.body, kind: outbox.kind, n: sql<number>`count(*)`,
          at: sql<Date>`max(created_at)`,
        }).from(outbox)
          .where(and(eq(outbox.schoolId, school.id),
            inArray(outbox.kind, ["blast", "email-blast"])))
          .groupBy(outbox.body, outbox.kind)
          .orderBy(desc(sql`max(created_at)`)).limit(6)
      : [],
    db.select({ annId: announcementAcks.announcementId }).from(announcementAcks)
      .where(and(eq(announcementAcks.schoolId, school.id), eq(announcementAcks.userId, user.id))),
  ]);
  const acked = new Set(myAcks.map((a) => a.annId));
  const className = new Map(cls.map((c) => [c.id, c.name]));
  let visible: Set<string> | null = null;
  if (user.role === "parent")
    visible = new Set((await getParentChildren(school.id, user.id)).map((k) => k.classId).filter(Boolean) as string[]);
  else if (user.role === "student")
    visible = new Set([(await getStudentSelf(school.id, user.id))?.classId].filter(Boolean) as string[]);
  const seeAnns = visible ? anns.filter((a) => !a.classId || visible.has(a.classId)) : anns;
  const seeEvts = visible ? evts.filter((e) => !e.classId || visible.has(e.classId)) : evts;
  const canPost = ["admin", "teacher", "platform_admin"].includes(user.role);
  const isAdmin = ["admin", "platform_admin"].includes(user.role);
  // who a blast reaches — the same distinct-phone / distinct-email rule sendBlast uses
  const reach = isAdmin
    ? await db.select({ phone: guardians.phone, email: guardians.email }).from(guardians)
        .where(eq(guardians.schoolId, school.id))
    : [];
  const emails = new Set(reach.map((g) => g.email).filter(Boolean)).size;
  // who gets a message how, the prices and the balance: the confirm box says the split, the cost and what is left
  const pingReach = isAdmin ? await parentReach(school) : null;
  // what was sent to parents, with who has opened it
  const sentMsgs = isAdmin
    ? await db.select().from(messages).where(and(eq(messages.schoolId, school.id), eq(messages.kind, "announcement")))
        .orderBy(desc(messages.createdAt)).limit(6)
    : [];
  const readBy = await readers(sentMsgs.map((m) => m.id));
  const audienceChips = (
    <div className="flex flex-wrap gap-2">
      {[["", "Whole school"], ...cls.map((c) => [c.id, c.name])].map(([v, label]) => (
        <label key={v} className="cursor-pointer rounded-full border border-border px-3 py-1.5 text-[14px] font-medium has-[:checked]:border-primary has-[:checked]:bg-brand-soft has-[:checked]:text-primary">
          <input type="radio" name="classId" value={v} defaultChecked={v === ""} className="sr-only" />
          {label}
        </label>
      ))}
    </div>
  );

  const write = asked === "notice" || asked === "event" || asked === "sms" ? asked : text ? "sms" : null; // a message written elsewhere opens ready to send

  // one feed, newest first, typed
  type FeedItem =
    | { type: "ann"; at: Date; a: typeof seeAnns[number] }
    | { type: "evt"; at: Date; e: typeof seeEvts[number] }
    | { type: "msg"; at: Date; m: typeof sentMsgs[number] }
    | { type: "blast"; at: Date; b: typeof blasts[number] };
  const feed: FeedItem[] = [
    ...seeAnns.map((a) => ({ type: "ann" as const, at: a.createdAt, a })),
    ...seeEvts.map((e) => ({ type: "evt" as const, at: e.startsAt, e })),
    ...sentMsgs.map((m) => ({ type: "msg" as const, at: m.createdAt, m })),
    ...blasts.map((b) => ({ type: "blast" as const, at: new Date(b.at), b })),
  ].sort((x, y) => +y.at - +x.at);

  return (
    <div className="max-w-3xl">
      <PageHeader title="Announcements" sub={canPost ? "Tell parents and staff something, and see what was said." : "What your school has said."} />
      {canPost && (
        <nav aria-label="Write" className={`mb-5 grid gap-2 ${isAdmin ? "grid-cols-3" : "grid-cols-1 sm:max-w-xs"}`}>
          {([["sms", "Message parents", "By SMS, Telegram and the app", MessageSquareText], ["notice", "Post a notice", "In the app, free", Megaphone], ["event", "Add an event", "On the calendar", CalendarDays]] as const)
            .filter(([k]) => isAdmin || k === "notice").map(([k, label, hint, Icon]) => (
              <SoftLink key={k} href={write === k ? "/comms" : `/comms?write=${k}`} aria-current={write === k ? "true" : undefined}
                className={cn("flex flex-col gap-1.5 rounded-lg px-3 py-3 shadow-[var(--shadow-sm)] sm:px-4", write === k ? "bg-primary text-primary-foreground" : "bg-card hover:bg-muted/60")}>
                <Icon size={19} className={write === k ? "" : "text-primary"} />
                <span className="text-[14.5px] font-semibold leading-tight">{label}</span>
                <span className={cn("text-[13px] leading-snug max-sm:hidden", write === k ? "opacity-85" : "text-muted-foreground")}>{hint}</span>
              </SoftLink>
            ))}
        </nav>
      )}
      {write === "notice" && canPost && (
        <Card className="mb-6"><h2 className="text-[17px] font-semibold">Post a notice</h2>
              <form action={postAnnouncement.bind(null, slug)} className="mt-3 space-y-2.5">
                <Field label="Title"><input name="title" required className={inputCls} /></Field>
                <Field label="What do you want to say?"><textarea name="body" rows={3} required className={inputCls} /></Field>
                <Field label="Who sees it">{audienceChips}</Field>
                <SubmitButton className={btnCls + " w-full"} pendingText="Sending…">Post the notice</SubmitButton>
                <p className="text-[14px] text-muted-foreground">It shows in the app the next time they open it, and stays until they tap Seen. No SMS is sent.</p>
              </form>
        </Card>
      )}
      {write === "event" && isAdmin && (
        <Card className="mb-6"><h2 className="text-[17px] font-semibold">Add an event</h2>
                <form action={createEvent.bind(null, slug)} className="mt-3 space-y-2.5">
                  <Field label="Event title"><input name="title" required className={inputCls} /></Field>
                  <Field label="Starts"><input name="startsAt" type="datetime-local" required className={inputCls} /></Field>
                  <Field label="Who it is for">{audienceChips}</Field>
                  <SubmitButton className={btnCls + " w-full"} pendingText="Adding…">Add event</SubmitButton>
                </form>
        </Card>
      )}
      {write === "sms" && isAdmin && (
        <Card className="mb-6"><h2 id="message" className="scroll-mt-24 text-[17px] font-semibold">Message all parents</h2>
                <BlastForm key={text} initial={text?.slice(0, 1000)} action={sendBlast.bind(null, slug)} schoolName={school.name} reach={pingReach!} emails={emails} />
        </Card>
      )}
        <div className="space-y-3">
          {feed.map((item, i) => {
            if (item.type === "ann") {
              const a = item.a;
              return (
                <div key={`a${a.id}`} className="rounded-lg bg-card p-4 shadow-[var(--shadow-sm)]">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-soft text-primary">
                      <Megaphone size={15} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[15.5px] font-semibold">{a.title}</p>
                      <p className="mt-0.5 whitespace-pre-wrap text-[15px]">{a.body}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-3 text-[13.5px] text-muted-foreground" data-nums="">
                        <span>{fmtDate(a.createdAt, { weekday: true })} · {a.classId ? className.get(a.classId) : "Whole school"}</span>
                        {acked.has(a.id) ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-[11.5px] font-medium text-success">
                            <CheckCircle2 size={11} /> Seen
                          </span>
                        ) : (
                          <form action={acknowledgeOne.bind(null, slug, a.id)} className="inline">
                            <SubmitButton pendingText="…"
                              className="rounded-full border border-primary/40 min-h-9 px-3 text-[14px] font-medium text-primary hover:bg-brand-soft">
                              Mark as seen
                            </SubmitButton>
                          </form>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            }
            if (item.type === "evt") {
              const e = item.e;
              const d = e.startsAt;
              return (
                <div key={`e${e.id}`} className="rounded-lg border border-border bg-card p-4 shadow-[var(--shadow-sm)]">
                  <div className="flex items-center gap-3.5">
                    <span className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-lg border border-border bg-muted/60">
                      <span className="text-[10px] font-bold tracking-wider text-danger">{MONTHS[d.getUTCMonth()]}</span>
                      <span className="text-lg font-bold leading-none" data-nums="">{d.getUTCDate()}</span>
                    </span>
                    <div className="min-w-0">
                      <p className="font-medium">{e.title}</p>
                      <p className="mt-0.5 text-[13.5px] text-muted-foreground" data-nums="">
                        {fmtDate(d, { weekday: true })}, {fmtTime(d)} · {e.classId ? className.get(e.classId) : "Whole school"}
                      </p>
                    </div>
                  </div>
                </div>
              );
            }
            if (item.type === "msg") {
              const m = item.m;
              const rb = readBy.get(m.id) ?? { read: [], unread: [] };
              const all = rb.read.length + rb.unread.length;
              return (
                <div key={`m${m.id}`} className="rounded-lg border border-dashed border-border bg-muted/30 p-3.5">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                      <MessageSquareText size={14} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[14px] font-semibold">
                        Message to parents
                        <span className="ml-2 font-normal normal-case" data-nums="">{fmtDate(m.createdAt, { weekday: true })}</span>
                      </p>
                      <p className="mt-0.5 whitespace-pre-wrap text-sm text-muted-foreground">{m.body}</p>
                      <details className="mt-2 text-[14px]">
                        <summary className="cursor-pointer font-semibold" data-nums="">Read by {rb.read.length} of {all}</summary>
                        {rb.unread.length > 0 && <p className="mt-1.5"><b>Not yet:</b> {rb.unread.join(", ")}</p>}
                        {rb.read.length > 0 && <p className="mt-1.5 text-muted-foreground"><b>Read:</b> {rb.read.join(", ")}</p>}
                      </details>
                      {rb.unread.length > 0 && pingReach && (
                        <form action={remindRest.bind(null, slug, m.id)} className="mt-2">
                          <ConfirmButton className={btnCls}
                            title={`Remind ${rb.unread.length} parent${rb.unread.length === 1 ? "" : "s"}?`}
                            body={`The ping goes again to everyone who has not opened it, free on Telegram and the app, by SMS for the rest. It costs up to GHS ${((rb.unread.length * pingReach.smsPrice) / 100).toFixed(2)}; your balance is GHS ${(pingReach.balance / 100).toFixed(2)}.`}
                            confirmLabel="Remind them">
                            Remind the rest
                          </ConfirmButton>
                        </form>
                      )}
                    </div>
                  </div>
                </div>
              );
            }
            const b = item.b;
            const isEmail = b.kind === "email-blast";
            return (
              <div key={`b${i}`} className="rounded-lg border border-dashed border-border bg-muted/30 p-3.5">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                    {isEmail ? <Mail size={14} /> : <MessageSquareText size={14} />}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold">
                      {isEmail ? "Email" : "SMS"} to parents
                      <span className="ml-2 font-normal normal-case" data-nums="">{String(b.n)} parents · {fmtDate(new Date(b.at), { weekday: true })}</span>
                    </p>
                    <p className="mt-0.5 text-sm text-muted-foreground">{b.body}</p>
                  </div>
                </div>
              </div>
            );
          })}
          {feed.length === 0 && <Empty art="empty-notices" title="Nothing on the board yet" hint="Announcements, events and messages to parents will appear here." />}
        </div>
    </div>
  );
}
