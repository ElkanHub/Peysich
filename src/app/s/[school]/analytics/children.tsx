import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { applicants, rooms, classes } from "@/db/schema";
import { getIntakeConfig, STAGE_LABEL } from "@/modules/admissions/config";
import { listTerms } from "@/core/terms";
import { rollOf } from "@/modules/analytics/facts";
import { share, type Kid } from "@/modules/analytics/math";
import { fmtDate } from "@/lib/day";
import { Bars, ByPick, Change, Columns, Headline, Names, Panelled, pc, type Bar, type View } from "./bits";

const WHY: Record<string, string> = { transferred: "Went to another school", withdrawn: "Taken out by the parent", completed: "Finished here", expelled: "Expelled", other: "Another reason" };

/** Is the school growing, who came, who left and why, and are the classes the right size. */
export async function Children({ v, admissions }: { v: View; admissions: boolean }) {
  const { f, scope } = v, roll = await rollOf(v.school.id), terms = await listTerms(v.school.id);
  const years = [...new Map(terms.map((t) => [t.yearId, t.year])).values()].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const y = f.term.year, i = years.findIndex((x) => x.id === y.id), last = years[i - 1];
  const ids = new Set(f.classes.map((c) => c.id)), inScope = (c: string | null) => !scope || (!!c && ids.has(c));
  const [caps, apps] = await Promise.all([
    db.select({ id: classes.id, n: rooms.capacity }).from(classes).innerJoin(rooms, eq(rooms.id, classes.roomId)).where(eq(classes.schoolId, v.school.id)),
    admissions && !scope ? db.select({ status: applicants.status, source: applicants.source, yearId: applicants.yearId, at: applicants.createdAt }).from(applicants).where(and(eq(applicants.schoolId, v.school.id))) : [],
  ]);
  const seats = getIntakeConfig(v.school.settings).seats, cap = new Map(caps.map((c) => [c.id, c.n]));
  const kidOf = new Map(roll.kids.map((k) => [k.id, k]));
  const inYear = (id: string | undefined) => new Map(roll.rows.filter((r) => r.y === id).map((r) => [r.s, r]));
  const now = inYear(y.id), was = inYear(last?.id);
  const here = f.kids.filter((k) => !f.live || k.status === "active");
  const within = (d: string | null) => !!d && d >= y.startsAt && d <= y.endsAt;
  const asKid = (id: string, classId: string | null): Kid => { const k = kidOf.get(id)!; return { id, name: `${k.f} ${k.l}`, classId: classId ?? "", sex: "", status: k.status, days: 0, absent: 0, late: 0, lastIn: null, streak: 0, billed: null, brought: 0, paid: 0, due: null, marks: new Map() }; };
  // new = on the roll this year, never before; the first year of records has nothing to compare with
  const seen = new Set(roll.rows.filter((r) => years.findIndex((x) => x.id === r.y) < i).map((r) => r.s));
  const fresh = last ? [...now.values()].filter((r) => !seen.has(r.s) && inScope(r.c) && kidOf.has(r.s)).map((r) => asKid(r.s, r.c)) : [];
  const left = roll.kids.filter((k) => k.status !== "active" && k.why !== "completed" && within(k.left) && inScope(now.get(k.id)?.c ?? was.get(k.id)?.c ?? k.classId)).map((k) => asKid(k.id, now.get(k.id)?.c ?? was.get(k.id)?.c ?? k.classId));
  // back = of last year's children who were not finishing, how many are on this year's roll
  const should = last ? [...was.values()].filter((r) => kidOf.has(r.s) && r.st !== "graduated" && kidOf.get(r.s)!.why !== "completed" && (!scope || ids.has(now.get(r.s)?.c ?? r.c))) : [];
  const back = should.filter((r) => now.has(r.s)), lost = should.filter((r) => !now.has(r.s)).map((r) => asKid(r.s, r.c));
  const lists: Record<string, Kid[]> = { fresh, left, lost };
  const list = v.list in lists ? v.list : left.length ? "left" : "fresh";
  const perYear = years.slice(Math.max(0, i - 5), i + 1).map((x) => { const n = roll.rows.filter((r) => r.y === x.id && inScope(r.c)).length; return { label: x.name.replace(/^20(\d\d)\/20(\d\d)$/, "$1/$2"), v: n, show: String(n) }; });
  const by = v.by || "size";
  const why = new Map<string, number>(); for (const k of left) { const w = WHY[kidOf.get(k.id)!.why ?? "other"] ?? WHY.other; why.set(w, (why.get(w) ?? 0) + 1); }
  const sizes = f.classes.map((c) => {
    const k = here.filter((x) => x.classId === c.id), same = f.classes.filter((x) => x.levelId === c.levelId).length, room = cap.get(c.id) ?? (seats[c.levelId] && same === 1 ? seats[c.levelId] : null);
    return { c, n: k.length, girls: k.filter((x) => x.sex === "female").length, room };
  }).filter((x) => x.n || x.room);
  const rows: Bar[] = by === "sex" ? sizes.map((x) => ({ key: x.c.id, label: x.c.name, v: share(x.girls, x.n), show: `${x.girls} girls, ${x.n - x.girls} boys`, sub: `${pc(share(x.girls, x.n))} girls` }))
    : by === "why" ? [...why.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ key: k, label: k, v: n, show: String(n) }))
    : sizes.map((x) => { const over = !!x.room && x.n > x.room; return { key: x.c.id, label: x.c.name, v: x.n, show: `${x.n}${x.room ? ` of ${x.room}` : ""}`, tone: over ? "warning" as const : "data" as const, sub: x.room ? (over ? `${x.n - x.room} more than there are places for` : x.n === x.room ? "Full" : `${x.room - x.n} place${x.room - x.n === 1 ? "" : "s"} free`) : undefined, href: v.go({ c: x.c.id, l: null, p: null }) }; });
  const thisIntake = apps.filter((a) => (a.yearId ? a.yearId === y.id : within(a.at.toISOString().slice(0, 10))));
  const stages: [string, string[]][] = [["Asked for a place", ["new", "screening", "offer", "admitted", "waitlist", "rejected"]], ["Interviewed or tested", ["screening", "offer", "admitted"]], ["Offered a place", ["offer", "admitted"]], ["Joined", ["admitted"]]];
  const src = new Map<string, number>(); for (const a of thisIntake) if (a.source) src.set(a.source, (src.get(a.source) ?? 0) + 1);

  return (
    <>
      <Panelled title="Children on the roll" sub={y.name}>
        <Headline value={String(here.length)} label={`${here.filter((k) => k.sex === "female").length} girls, ${here.filter((k) => k.sex === "male").length} boys`}
          aside={last && <dl className="flex flex-wrap gap-x-6 gap-y-2 text-[14px]" data-nums=""><div><dt className="text-muted-foreground">New this year</dt><dd className="text-[19px] font-semibold">{fresh.length}</dd></div><div><dt className="text-muted-foreground">Left this year</dt><dd className="text-[19px] font-semibold">{left.length}</dd></div>{should.length > 0 && <div><dt className="text-muted-foreground">Came back from last year</dt><dd className="text-[19px] font-semibold">{pc(share(back.length, should.length))}</dd></div>}</dl>}>
          {last && <Change now={now.size && !scope ? now.size : null} was={was.size} against="last year" />}
        </Headline>
        {perYear.length > 1 && <><p className="mb-3 text-[14px] text-muted-foreground">Children each year</p><div className="pb-7"><Columns bins={perYear} /></div></>}
      </Panelled>

      {sizes.length > 0 && <Panelled title={by === "why" ? "Why children left" : "Class by class"} sub={by === "size" ? (sizes.some((x) => x.room) ? "How full each class is." : "Set how many places each class has under Admissions, Seats and documents, and full classes show here.") : by === "sex" ? "The bar is the share of girls." : `Of the ${left.length} who left in ${y.name}.`}>
        <ByPick active={by} href={(k) => v.go({ by: k })} options={[["size", "Class size"], ["sex", "Girls and boys"], ["why", "Why they left"]]} />
        <Bars rows={rows} max={by === "sex" ? 100 : undefined} empty="Nobody has left this year." />
      </Panelled>}

      {thisIntake.length > 0 && <Panelled title="New applications" sub="Where families stop on the way to joining. The biggest step down is the one to fix.">
        <Bars rows={stages.map(([l, st]) => { const n = thisIntake.filter((a) => st.includes(a.status)).length; return { key: l, label: l, v: n, show: String(n), note: l === "Joined" ? `${pc(share(n, thisIntake.length))} of all who asked` : undefined }; })} />
        {src.size > 0 && <p className="mt-3 text-[14.5px] text-muted-foreground">They heard of the school through: {[...src.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([s, n]) => `${s} (${n})`).join(", ")}.</p>}
        {thisIntake.some((a) => ["waitlist", "rejected"].includes(a.status)) && <p className="mt-1 text-[14.5px] text-muted-foreground">{(["waitlist", "rejected"] as const).map((s) => `${STAGE_LABEL[s]}: ${thisIntake.filter((a) => a.status === s).length}`).join(". ")}.</p>}
      </Panelled>}

      {(last || left.length > 0) && <Names v={{ ...v, list }} title="Who came and who left" tab="academics"
        chips={[["fresh", "New this year", fresh.length], ["left", "Left this year", left.length], ...(last ? [["lost", "Did not come back", lost.length] as [string, string, number]] : [])]}
        rows={lists[list].map((k) => ({ k })).sort((a, b) => a.k.name.localeCompare(b.k.name))}
        line={({ k }) => { const r = kidOf.get(k.id)!; return list === "fresh" ? (r.joined ? `joined ${fmtDate(r.joined)}` : "joined this year") : `${WHY[r.why ?? "other"] ?? WHY.other}${r.to ? `, ${r.to}` : ""}${r.left ? `, ${fmtDate(r.left)}` : ""}`; }}
        none={{ fresh: "Nobody new this year.", left: "Nobody has left this year.", lost: "Everybody came back." }[list]!} />}
    </>
  );
}
