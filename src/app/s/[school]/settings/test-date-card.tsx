import { schoolToday, testDateOf } from "@/core/clock";
import { getPlan } from "@/core/term-plan";
import { fmtKey } from "@/core/term-phase";
import { jumpsFor } from "@/core/test-clock";
import { listTerms } from "@/core/terms";
import { Card, Field, btnCls, btnGhostCls, inputCls } from "@/ui/kit";
import { SubmitButton } from "@/ui/feedback";
import { saveTestContacts, setTestDate } from "./test-date-actions";

/** Test schools only: move the school to any day of the term and see what
 *  everyone sees. */
export async function TestDateCard({ slug, school }: { slug: string; school: { id: string; isTest: boolean; settings: unknown } }) {
  const on = testDateOf(school), today = schoolToday(school);
  const all = [...await listTerms(school.id)].reverse(); // oldest first
  // the term to walk through: the one of the day it stands on, else the next, else the last
  const term = all.find((t) => t.startsAt <= today && t.endsAt >= today)
    ?? all.find((t) => t.state === "ended") ?? all.find((t) => t.startsAt > today) ?? all.at(-1);
  const next = term ? all.find((t) => t.startsAt > term.endsAt) ?? null : null;
  const prev = term ? all.filter((t) => t.endsAt < term.startsAt).at(-1) ?? null : null;
  const jumps = term ? jumpsFor(term, await getPlan(term.id), next, prev) : [];
  const contacts = ((school.settings as { testContacts?: string[] }).testContacts ?? []).join(", ");
  const move = setTestDate.bind(null, slug);
  return (
    <Card className="border-warning/50">
      <div id="test-date" className="flex scroll-mt-24 flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[16px] font-semibold">Test date</h2>
        <span className="text-[13.5px] text-muted-foreground">{on ? `On: ${fmtKey(on)} ${on.slice(0, 4)}` : "Off: the real date"}</span>
      </div>
      <p className="mt-1 text-[14px] text-muted-foreground">
        This is a test school. Move it to any day of {term?.name ?? "the term"} and every screen, for every login, behaves as if it were that day.
        The terms are opened and closed to match, and nothing is sent outside the app.
      </p>
      {term && (
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {jumps.map((j) => (
            <form key={j.key} action={move}>
              <input type="hidden" name="date" value={j.date} />
              {(j.key === "ended" || j.key === "overdue") && <input type="hidden" name="leaveOpen" value={term.id} />}
              <SubmitButton pendingText="Moving…" className={`h-full w-full rounded-lg border px-3 py-2.5 text-left hover:bg-muted ${on === j.date ? "border-primary bg-brand-soft" : "border-border"}`}>
                <span className="block w-full">
                  <span className="block text-[14.5px] font-semibold">{j.label}</span>
                  <span className="block text-[12.5px] text-muted-foreground" data-nums="">{fmtKey(j.date)} · {j.what}</span>
                </span>
              </SubmitButton>
            </form>
          ))}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <form action={move} className="flex min-w-0 flex-1 items-end gap-2">
          <div className="min-w-0 flex-1"><Field label="Any other day"><input type="date" name="date" defaultValue={on ?? today} required className={inputCls} /></Field></div>
          <SubmitButton className={btnGhostCls} pendingText="Moving…">Go</SubmitButton>
        </form>
        {on && <form action={move}><SubmitButton className={btnCls} pendingText="Returning…">Back to today</SubmitButton></form>}
      </div>
      <form action={saveTestContacts.bind(null, slug)} className="mt-4 flex flex-wrap items-end gap-2 border-t border-border pt-4">
        <div className="min-w-0 flex-1 basis-56">
          <Field label="Phones and emails that may get real test messages">
            <input name="contacts" defaultValue={contacts} placeholder="0241234567, you@example.com" className={inputCls} />
          </Field>
        </div>
        <SubmitButton className={btnGhostCls} pendingText="Saving…">Save</SubmitButton>
        <p className="basis-full text-[13px] text-muted-foreground">
          The parents here are made up, but their numbers may belong to real people. Only these get SMS or email from this school, and none while a test date is on.
        </p>
      </form>
    </Card>
  );
}
