import type { ReactNode } from "react";
import Link from "next/link";
import { Download } from "lucide-react";
import { SECTIONS, SECTION_LABELS, getStructure } from "@/core/academics";
import { getCurrentTerm, requireModule } from "@/core/school-context";
import { scoreSheetStatus } from "@/core/term-plan";
import { pickerTerms } from "@/core/terms";
import { beforeFor, classesOf, termFactsOf, within } from "@/modules/analytics/facts";
import { Empty, PageHeader, Tabs, btnCls } from "@/ui/kit";
import { Panel } from "@/ui/panel";
import { TermPicker } from "@/ui/term-picker";
import type { View } from "./bits";
import { Attendance } from "./attendance";
import { Children } from "./children";
import { Money } from "./money";
import { OverYears } from "./over-years";
import { ScopePick } from "./scope-pick";
import { Scores } from "./scores";
import { Summary } from "./summary";
import { Teachers } from "./teachers";

type Sp = { s?: string; t?: string; c?: string; sub?: string; by?: string; l?: string; p?: string };
const SAY: Record<string, string> = {
  "": "What needs you, and the numbers behind it.", attendance: "Who comes, who does not, and where.", scores: "How the children are doing, and where they need help.",
  money: "What has come in, and who owes the rest.", children: "Who joined, who left, and how full the classes are.", teachers: "Whether the daily work is getting done.", years: "Each term beside the ones before it.",
};

/** Analytics. Every number is about one group of children (the whole school, a part
 *  of it, a class) in one term, and opens onto the smaller groups and then the
 *  children that make it up. The address holds every choice, so a view can be
 *  sent to someone or come back to with the back button. */
export default async function Analytics({ params, searchParams }: { params: Promise<{ school: string }>; searchParams: Promise<Sp> }) {
  const { school: slug } = await params, sp = await searchParams;
  const { school, modules } = await requireModule(slug, "analytics", ["admin"]);
  const has = { fees: modules.has("fees"), attendance: modules.has("attendance"), assessment: modules.has("assessment") };
  const tabs: [string, string][] = [["", "Summary"], ...(has.attendance ? [["attendance", "Attendance"] as [string, string]] : []), ...(has.assessment ? [["scores", "Scores"] as [string, string]] : []),
    ...(has.fees ? [["money", "Money"] as [string, string]] : []), ["children", "Children"], ["teachers", "Teachers"], ["years", "Over the years"]];
  const s = tabs.some(([k]) => k === sp.s) ? sp.s! : "";
  const [term, cls] = await Promise.all([getCurrentTerm(school.id), classesOf(school.id)]);
  if (!term) return (
    <div className="max-w-4xl"><PageHeader title="Analytics" sub={SAY[""]} />
      <Empty state="welcome" title="Nothing to count yet" hint="Set your term dates first. The numbers fill in by themselves as registers, scores and payments come in." action={<Link href="/settings?s=calendar" className={btnCls}>Set the dates</Link>} /></div>
  );
  const terms = await pickerTerms(school.id, term.id), t = terms.some((x) => x.id === sp.t) ? sp.t! : term.id;
  const scope = SECTIONS.some((x) => x === sp.c) || cls.some((c) => c.id === sp.c) ? sp.c! : "";
  const choice = { s, t: t === term.id ? "" : t, c: scope, sub: s === "scores" ? sp.sub ?? "" : "", by: sp.by ?? "", l: sp.l ?? "", p: "" };
  const go: View["go"] = (change) => {
    // a new section starts clean, but the term and the class stay chosen
    const base = "s" in change ? { t: choice.t, c: choice.c } : choice;
    const q = new URLSearchParams(Object.entries({ ...base, ...change }).filter((e): e is [string, string] => !!e[1]));
    return `/analytics${q.size ? `?${q}` : ""}`;
  };
  const csv = new URLSearchParams(Object.entries({ s, t, c: scope }).filter(([, x]) => x));

  return (
    <div className="max-w-4xl">
      <PageHeader title="Analytics" sub={SAY[s]} />
      <Tabs active={s || "sum"} tabs={tabs.map(([k, label]) => ({ key: k || "sum", label, href: go({ s: k || null }) }))} />
      {s !== "years" && (
        <div className="mb-5 flex flex-wrap items-center gap-2.5">
          <ScopePick value={scope} classes={cls} sections={SECTIONS.filter((x) => cls.some((c) => c.section === x)).map((x) => ({ id: x, name: SECTION_LABELS[x] }))} />
          <TermPicker terms={terms} active={t} drop={["p", "l"]} />
          <a href={`/api/analytics/csv?${csv}`} className="flex h-10 items-center gap-1.5 px-1.5 text-[14px] font-medium text-muted-foreground hover:text-foreground max-sm:hidden"><Download size={15} /> Download for Excel</a>
        </div>
      )}
      <Panel key={JSON.stringify([s, t, scope])} what="the numbers" rows={7}>
        {s === "years" ? <OverYears schoolId={school.id} /> : <Body />}
      </Panel>
      {s !== "years" && <a href={`/api/analytics/csv?${csv}`} className="mt-5 flex min-h-11 items-center justify-center gap-2 text-[14.5px] font-medium text-muted-foreground sm:hidden"><Download size={16} /> Download these children for Excel</a>}
    </div>
  );

  async function Body(): Promise<ReactNode> {
    const all = await termFactsOf(school.id, t);
    if (!all) return null;
    const [S, before] = await Promise.all([getStructure(school.id), all.before ? termFactsOf(school.id, all.before.id) : null]);
    const f = within(all, scope), prev = before ? beforeFor(before, f, scope) : null;
    const v: View = {
      slug, school, f, prev, scope, one: f.classes.length === 1 && scope === f.classes[0].id ? f.classes[0] : null,
      subject: choice.sub && S.subjectById.has(choice.sub) ? choice.sub : null, subjectName: (id) => S.subjectById.get(id)?.name ?? "A subject", by: choice.by, list: choice.l, page: Math.min(50, Math.max(1, Number(sp.p) || 1)), go,
    };
    if (s === "attendance") return <Attendance v={v} />;
    if (s === "scores") {
      const st = f.started ? await scoreSheetStatus(school.id, f.term.id) : null, ids = new Set(f.classes.map((c) => c.id));
      const due = st?.sheets.filter((x) => ids.has(x.classId)).length ?? 0;
      return <Scores v={v} S={S} sheets={st && due > st.missing.filter((x) => ids.has(x.classId)).length ? { of: due, in: due - st.missing.filter((x) => ids.has(x.classId)).length } : null} />;
    }
    if (s === "money") return <Money v={v} />;
    if (s === "children") return <Children v={v} admissions={modules.has("admissions")} />;
    if (s === "teachers") return <Teachers v={v} S={S} />;
    return <Summary v={v} has={has} all={v.list === "first"} />;
  }
}
