import Link from "next/link";
import { schoolToday } from "@/core/clock";
import { getHolidayMap } from "@/core/calendar";
import { requireModule } from "@/core/school-context";
import { getPlan } from "@/core/term-plan";
import { fmtKey, parentText, phaseLine, PLAN_KINDS, PLAN_WORDS, planProblem, suggestPlan, upcoming } from "@/core/term-phase";
import { listTerms } from "@/core/terms";
import { KeyDates } from "@/ui/key-dates";
import { Sheet, SheetForm } from "@/ui/sheet";
import { Card, Empty, PageHeader, inputCls } from "@/ui/kit";
import { saveTermPlan } from "./actions";

/** The term plan: five dates that tell the whole app what the school should be
 *  doing this week. Opens with dates already suggested. */
export default async function TermPlan({ params, searchParams }: {
  params: Promise<{ school: string }>; searchParams: Promise<{ t?: string; moved?: string }>;
}) {
  const { school: slug } = await params;
  const { t, moved } = await searchParams;
  const { school } = await requireModule(slug, "comms", ["admin"]);
  const today = schoolToday(school);
  const all = [...await listTerms(school.id)].reverse(); // oldest first
  const live = all.filter((x) => x.state !== "closed");
  const term = all.find((x) => x.id === t) ?? live[0] ?? all.at(-1);
  if (!term) return (
    <div className="max-w-2xl">
      <PageHeader title="Term plan" sub="The key dates of the term" />
      <Empty title="No terms yet" hint="Give the school year its dates first, under School settings → Academics." />
    </div>
  );
  const off = await getHolidayMap(school.id);
  const saved = await getPlan(term.id);
  const closed = term.state === "closed";
  const plan = saved.length || closed ? saved : suggestPlan(term, (d) => off.has(d));
  const bad = saved.length ? planProblem(term, saved) : "";
  const next = all.find((x) => x.startsAt > term.endsAt) ?? null;
  const tell = ([...PLAN_KINDS.filter((k) => k !== "scores_due"), "vacation"] as const)
    .map((k) => ({ k, label: k === "vacation" ? "Vacation" : PLAN_WORDS[k].label, text: parentText(k, term, saved, next) })).filter((x) => x.text);

  return (
    <div className="max-w-2xl space-y-4">
      <PageHeader title="Term plan" sub={`${term.year.name} · ${term.name} · ${fmtKey(term.startsAt)} to ${fmtKey(term.endsAt)}`} action={closed ? undefined : (
        <Sheet key={term.id} id="dates" label={saved.length ? "Change the dates" : "Set the dates"} title="Term plan dates" sub="Clear any your school does not have.">
          <SheetForm action={saveTermPlan.bind(null, slug, term.id)} save="Save the plan">
            {PLAN_KINDS.map((k) => {
              const w = PLAN_WORDS[k], p = plan.find((x) => x.kind === k);
              const input = { type: "date", min: term.startsAt, max: term.endsAt, className: inputCls };
              return (
                <fieldset key={k}>
                  <legend className="text-[15px] font-semibold">{w.label}</legend>
                  <p className="mb-1.5 text-[13.5px] text-muted-foreground">{w.what}</p>
                  <div className={w.range ? "grid grid-cols-2 gap-2" : ""}>
                    <input {...input} aria-label={`${w.label}: ${w.range ? "first day" : "day"}`} name={`${k}_from`} defaultValue={p?.startsOn ?? ""} />
                    {w.range && <input {...input} aria-label={`${w.label}: last day`} name={`${k}_to`} defaultValue={p?.endsOn ?? ""} />}
                  </div>
                </fieldset>
              );
            })}
          </SheetForm>
        </Sheet>
      )} />
      {live.length > 1 && (
        <nav className="chip-row flex flex-wrap gap-2">
          {live.map((x) => (
            <Link key={x.id} href={`/calendar/plan?t=${x.id}`}
              className={`rounded-full border px-3.5 py-1.5 text-[14px] font-medium ${x.id === term.id ? "border-primary bg-brand-soft text-primary" : "border-border hover:bg-muted"}`}>
              {x.name}
            </Link>
          ))}
        </nav>
      )}
      {(bad || moved) && (
        <p className="rounded-lg bg-warning-soft px-4 py-3 text-[14.5px] font-medium text-warning">{bad || "The term's dates moved. Check that the plan still fits."}</p>
      )}
      <Card>
        <p className="text-[14.5px] text-muted-foreground">
          {closed ? "This term is closed. These are the dates it ran to."
            : saved.length ? phaseLine(term, saved, today, next)
            : "These dates are suggested from the term's length. Open Set the dates, change what is different at your school, then save."}
        </p>
        <dl className="mt-3 divide-y divide-border">
          {PLAN_KINDS.map((k) => { const p = plan.find((x) => x.kind === k); return (
            <div key={k} className="flex min-h-11 items-center justify-between gap-3 py-2"><dt className="text-[15px]">{PLAN_WORDS[k].label}</dt>
              <dd className={`text-right text-[15px] ${p ? "font-medium" : "text-muted-foreground"}`} data-nums="">{p ? `${fmtKey(p.startsOn)}${p.endsOn > p.startsOn ? ` to ${fmtKey(p.endsOn)}` : ""}` : "Not set"}</dd></div>
          ); })}
        </dl>
      </Card>

      {saved.length > 0 && !closed && (
        <>
          <Card>
            <h2 className="font-semibold">Tell parents</h2>
            <p className="mt-1 text-[14px] text-muted-foreground">Nothing is sent by itself. Each one opens a message already written; you see who gets it and the cost before it goes.</p>
            <ul className="mt-3 divide-y divide-border">
              {tell.map((x) => (
                <li key={x.k} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="min-w-0 text-[14px]"><b>{x.label}.</b> <span className="text-muted-foreground">{x.text}</span></span>
                  <Link href={`/comms?open=sms&text=${encodeURIComponent(x.text)}`} className="shrink-0 text-[14px] font-medium text-primary">Write it →</Link>
                </li>
              ))}
            </ul>
          </Card>
          <KeyDates rows={upcoming(term, saved, today, next)} />
        </>
      )}
    </div>
  );
}
