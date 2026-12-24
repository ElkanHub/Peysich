import type { ReactNode } from "react";
import Link from "next/link";
import { getCurrentTerm } from "@/core/school-context";
import { schoolToday } from "@/core/clock";
import { getHolidayMap, getSchoolHours, isWeekend, weekOfTerm } from "@/core/calendar";
import { getPlan } from "@/core/term-plan";
import { inWords, PLAN_WORDS, upcoming } from "@/core/term-phase";
import { addDays, CORRECTION_DAYS, listTerms, schoolWritable } from "@/core/terms";
import { yearEndOf } from "@/core/year-end";
import { fmtDate } from "@/lib/day";
import { greeting, pickHero, type HeroRole } from "@/lib/hero";
import { closeTermAction, openTermAction } from "@/app/s/[school]/term-actions";
import { SubmitButton } from "./feedback";
import { btnCls, btnGhostCls, Card } from "./kit";
import { SchoolClock } from "./school-clock";

export const glassChip = "inline-flex items-center gap-1.5 rounded-md bg-white/15 px-2.5 py-1 text-[13.5px] font-medium text-white backdrop-blur-sm";

/** Home, for everyone: the photograph is the room, the work is a sheet on top
 *  of it. The greeting sits on the picture; scrolling lifts the sheet over it
 *  and the picture fades away (globals.css .home-photo), so nothing is ever read
 *  against a photograph. No script: the browser ties the fade to the scroll. */
export function Stage({ role, title, line, chips, children }: {
  role: HeroRole; title: string; line?: ReactNode; chips?: ReactNode; children: ReactNode;
}) {
  const pick = pickHero(role);
  return (
    <>
      <div aria-hidden className="home-photo pointer-events-none fixed inset-x-0 top-0 h-[27rem] overflow-hidden bg-ink print:hidden lg:left-60 lg:h-[22rem]">
        <picture>
          <source media="(min-width: 640px)" srcSet={`/hero/${pick}.webp`} />
          <img src={`/hero/hero-${pick}-portrait.webp`} alt="" decoding="async" fetchPriority="high" className="h-full w-full object-cover object-[center_24%]" />
        </picture>
        <div className="absolute inset-0 bg-[linear-gradient(180deg,rgb(26_18_24/.62)_0%,rgb(26_18_24/.3)_26%,rgb(26_18_24/.82)_72%,rgb(26_18_24/.95)_100%)]" />
      </div>
      <header className="home-hello relative z-10 pb-5 pt-14 text-white sm:pt-10 lg:pt-6">
        <h1 className="max-w-2xl text-[27px] font-bold leading-[1.12] tracking-[-0.03em] sm:text-[34px]">{title}</h1>
        {line && <p className="mt-1.5 max-w-xl text-[15px] leading-snug text-white/90">{line}</p>}
        {chips && <div className="chip-row mt-3 flex flex-wrap gap-2" data-nums="">{chips}</div>}
      </header>
      <div className="relative z-10 -mx-4 min-h-[calc(100dvh-14rem)] rounded-t-2xl bg-background px-4 pb-2 pt-5 lg:-mx-8 lg:px-8 lg:pt-7">{children}</div>
    </>
  );
}

/** The school's Home: greeting, today, the week of the term, the school clock
 *  and the next date as chips on the picture. Between terms the sheet opens with
 *  the ceremony: close the term that ended, open the next (admins only). */
export async function HomeStage({ school, slug, role, name, title, line, family, children }: {
  school: { id: string; status: string; isTest: boolean; settings: unknown }; slug: string;
  role: "admin" | "teacher" | "parent" | "student"; name: string;
  /** replaces the greeting (a first visit is not "good afternoon") */
  title?: string; line?: ReactNode;
  /** parents and students do not need the staff's own deadlines */
  family?: boolean; children: ReactNode;
}) {
  const today = schoolToday(school), admin = role === "admin";
  const term = await getCurrentTerm(school.id);
  const hello = title ?? `${greeting()}, ${name.split(" ")[0]}`;
  const date = <span className={glassChip}>{fmtDate(today, { weekday: true })}</span>;
  if (!term) return <Stage role={role} title={hello} line={line} chips={date}>{children}</Stage>;

  const [holidays, all, plan] = await Promise.all([getHolidayMap(school.id), listTerms(school.id), getPlan(term.id)]);
  const hours = getSchoolHours(school.settings);
  const { current, total } = weekOfTerm(term, today);
  const next = [...all].reverse().find((t) => t.state === "upcoming");
  const off = isWeekend(today) ? "Weekend" : holidays.has(today) ? `${holidays.get(today)}, no school`
    : term.state !== "open" || today < term.startsAt ? "No school today" : null;
  const ahead = term.state !== "open" ? null : upcoming(term, plan.filter((p) => !family || p.kind !== "scores_due"), today)
    .find((u) => !(u.now && u.label === PLAN_WORDS.midterm.label)); // the break already shows as "no school"
  const yearDone = admin && term.state === "closed" && (await yearEndOf(school.id)).ok;
  const canOpen = admin && !yearDone && schoolWritable(school.status) && next && (term.state === "closed" || term.state === "upcoming");
  const overdue = term.state === "ended" && today > addDays(term.endsAt, CORRECTION_DAYS);

  return (
    <Stage role={role} title={hello} line={line} chips={<>
      {date}
      <span className={glassChip}>{term.state === "open" && current && current <= total ? `Week ${current} of ${total}` : term.name}</span>
      <SchoolClock open={hours.open} close={hours.close} off={off} className={glassChip} />
      {ahead && <span className={glassChip}>{ahead.label} {inWords(ahead)}</span>}
    </>}>
      {admin && term.state === "ended" && (
        <Card id="term" className="mb-4 scroll-mt-20">
          <p className="text-[16px] font-semibold">{term.name} ended {fmtDate(term.endsAt, { weekday: true })}{overdue ? " and is still not closed" : ""}</p>
          <p className="mt-1 text-[14.5px] text-muted-foreground">Closing locks its registers and scores and puts everything in Archives. You can reopen it if something must change.</p>
          <form action={closeTermAction.bind(null, slug, term.id)} className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <SubmitButton className={btnCls} pendingText="Closing…">Close {term.name}</SubmitButton>
            <label className="flex min-h-10 items-center gap-2 text-[14px] text-muted-foreground"><input type="checkbox" name="anyway" /> Close even if report cards have not gone out</label>
          </form>
        </Card>
      )}
      {canOpen && (
        <Card id="term" className="mb-4 flex scroll-mt-20 flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 text-[15px]"><b>{next.name}</b> opens by itself on {fmtDate(next.startsAt, { weekday: true })}.</p>
          <form action={openTermAction.bind(null, slug, next.id)}>
            <SubmitButton className={btnGhostCls} pendingText="Opening…">Open {next.name}{next.startsAt > today ? " early" : ""}</SubmitButton>
          </form>
        </Card>
      )}
      {yearDone && (
        <Card id="term" className="mb-4 flex scroll-mt-20 flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 text-[15px]">Every term of <b>{term.year?.name}</b> is closed.</p>
          <Link href="/settings/promotion" className={btnCls}>Move the children up</Link>
        </Card>
      )}
      {children}
    </Stage>
  );
}
