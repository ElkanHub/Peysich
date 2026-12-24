import { Suspense } from "react";
import { TableSearch } from "@/ui/table-search";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { requireSchool, getTeacherClassIds } from "@/core/school-context";
import { fmtDay, listTerms, pickerTerms } from "@/core/terms";
import { archiveIndex, archivePage, STAFF_SECTIONS } from "@/core/term-archive";
import { Card, DataTable, Empty, PageHeader, Row, SectionHead, Stat, StatStrip, Td, Tr, btnGhostCls } from "@/ui/kit";
import { Pagination } from "@/ui/list-controls";
import { Panel } from "@/ui/panel";
import { TermPicker } from "@/ui/term-picker";

const PER = 40;
const ghs = (p: number) => `GHS ${Math.round(p / 100).toLocaleString("en-GB")}`;
/** The sections, grouped the way a person looks for them, each with what it answers. */
const GROUPS: [string, [string, string][]][] = [
  ["Children", [["roll", "Who was in which class"], ["registers", "Each child's days in school"], ["admissions", "Who applied and who came in"], ["transport", "Who rode which route"]]],
  ["Learning", [["reports", "Every card that went home"], ["scores", "Marks by child and subject"], ["skills", "Preschool ratings"], ["homework", "What was set and handed in"], ["timetable", "The week as it ran"]]],
  ["Money", [["fees", "What each class was charged"], ["bills", "Every child's bill"], ["payments", "Every receipt"], ["adjustments", "Discounts and waivers"], ["ledger", "Every entry, in order"]]],
  ["Messages and calendar", [["notices", "What the school sent"], ["sent", "Each message and its state"], ["calendar", "Events, holidays and key dates"]]],
  ["Office", [["staff", "Who taught what, and leave taken"], ["library", "Books lent"], ["inventory", "Things kept"], ["audit", "Who changed what"]]],
];

/** One closed term. First what it holds, grouped; then one section at a time,
 *  forty lines to a page, searched in the database. */
export default async function TermArchive({ params, searchParams }: {
  params: Promise<{ school: string; termId: string }>;
  searchParams: Promise<{ s?: string; q?: string; page?: string; t?: string }>;
}) {
  const { school: slug, termId: routeTerm } = await params;
  const sp = await searchParams;
  const termId = sp.t || routeTerm; // the picker keeps the section and changes the term
  const { school, user } = await requireSchool(slug, ["admin", "teacher"]);
  const term = (await listTerms(school.id)).find((t) => t.id === termId);
  if (!term || term.state !== "closed" || !term.openedAt) notFound();
  const mine = user.role === "teacher" ? await getTeacherClassIds(school.id, user.id) : null;
  const index = (await archiveIndex(school.id, termId, mine)).filter((s) => !mine || STAFF_SECTIONS.has(s.section));
  const active = index.find((s) => s.section === sp.s);
  const picker = <TermPicker terms={(await pickerTerms(school.id)).filter((t) => t.state === "closed")} active={termId} drop={["page", "q"]} />;
  const sum = term.closeSummary;
  const title = `${term.name}, ${term.year.name}`;

  if (active) return (
    <div>
      <PageHeader back={{ href: `/archives/${termId}`, label: title }} title={active.title} sub="Kept as it was. Read only." action={picker} />
      <Panel key={`${termId}:${active.section}`} what={active.title.toLowerCase()} rows={8}>
        <Rows schoolId={school.id} termId={termId} section={active.section} columns={active.columns} q={sp.q} page={Math.max(1, Number(sp.page) || 1)} mine={mine} title={active.title} term={title} />
      </Panel>
    </div>
  );

  const known = new Map(index.map((s) => [s.section, s]));
  const placed = new Set(GROUPS.flatMap(([, xs]) => xs.map(([k]) => k)));
  const other = index.filter((s) => !placed.has(s.section)).map((s): [string, string] => [s.section, ""]);
  const groups = [...GROUPS, ...(other.length ? [["More", other] as [string, [string, string][]]] : [])];
  const empty = index.filter((s) => !s.count).map((s) => s.title);
  return (
    <div className="max-w-3xl">
      <PageHeader back={{ href: "/archives", label: "Archives" }} title={title} sub={`${fmtDay(term.startsAt)} to ${fmtDay(term.endsAt)}${term.closedBy ? ` · closed by ${term.closedBy}` : ""}`} action={picker} />
      {sum && (
        <StatStrip cols={mine ? 3 : 4}>
          <Stat label="On roll" value={String(sum.students)} />
          <Stat label="Attendance" value={sum.attendanceRate !== null ? `${sum.attendanceRate}%` : "—"} />
          <Stat label="Report cards" value={String(sum.reportCards)} />
          {!mine && <Stat label="Collected" value={ghs(sum.collectedPesewas)} hint={sum.outstandingPesewas > 0 ? `${ghs(sum.outstandingPesewas)} owed at the close` : undefined} />}
        </StatStrip>
      )}
      {groups.map(([name, keys]) => {
        const rows = keys.flatMap(([k, hint]) => { const s = known.get(k); return s?.count ? [{ s, hint }] : []; });
        if (!rows.length) return null;
        return (
          <section key={name}>
            <SectionHead title={name} />
            <Card className="divide-y divide-border p-0">
              {rows.map(({ s, hint }) => (
                <Row key={s.section} href={`/archives/${termId}?s=${s.section}`} title={s.title} sub={hint} className="first:rounded-t-lg last:rounded-b-lg"
                  trailing={<span className="text-[14px] text-muted-foreground" data-nums="">{s.count.toLocaleString("en-GB")}</span>} />
              ))}
            </Card>
          </section>
        );
      })}
      {empty.length > 0 && <p className="mt-5 text-[13.5px] text-muted-foreground">Nothing was recorded for: {empty.join(", ").toLowerCase()}.</p>}
      {user.role === "admin" && <a href={`/api/export/term?t=${termId}`} className={btnGhostCls + " mt-5"} download><Download size={15} /> Download everything as a spreadsheet</a>}
    </div>
  );
}

async function Rows({ schoolId, termId, section, columns, q, page, mine, title, term }: {
  schoolId: string; termId: string; section: string; columns: [string, string][]; q?: string; page: number; mine: Set<string> | null; title: string; term: string;
}) {
  const { rows, total } = await archivePage(schoolId, termId, section, { q, page, per: PER, classIds: mine });
  return (
    <>
      {/* a phone reads two lines a row, not a stack of labels */}
      <div className="md:hidden">
        <Suspense><div className="mb-3 overflow-hidden rounded-lg bg-card shadow-[var(--shadow-sm)]"><TableSearch placeholder="A name, a class, a date" /></div></Suspense>
        {rows.length > 0 && <Card className="divide-y divide-border p-0">
          {rows.map((r, i) => {
            const [first, ...rest] = columns;
            const body = <>
              <span className="block text-[15px] font-semibold">{String(r[first[0]] ?? "") || "—"}</span>
              <span className="mt-0.5 block text-[13.5px] leading-relaxed text-muted-foreground" data-nums="">
                {rest.filter(([k]) => String(r[k] ?? "")).map(([k, l], n) => <span key={k}>{n > 0 && " · "}{/^(class|student|subject|when|what|status)$/i.test(l) ? "" : `${l} `}<span className="text-foreground">{String(r[k])}</span></span>)}
              </span></>;
            return r._link ? <Link key={i} href={r._link} prefetch={false} className="block px-4 py-3 active:bg-muted">{body}</Link> : <div key={i} className="px-4 py-3">{body}</div>;
          })}
        </Card>}
      </div>
      <div className="max-md:hidden">
      <DataTable search={{ placeholder: "A name, a class, a date, a number" }} head={[...columns.map(([, l]) => l), ""]}>
        {rows.map((r, i) => (
          <Tr key={i}>
            {columns.map(([k], n) => <Td key={k} className={n === 0 ? "font-medium" : "max-w-[24rem]"} data-nums="">{String(r[k] ?? "") || "—"}</Td>)}
            <Td className="text-right">{r._link ? <Link href={r._link} className="inline-flex min-h-9 items-center whitespace-nowrap text-[14px] font-medium text-primary">Open</Link> : null}</Td>
          </Tr>
        ))}
      </DataTable>
      </div>
      {!rows.length && <div className="mt-3"><Empty title={q ? "Nothing matches" : "Nothing recorded"} hint={q ? `No line in ${title.toLowerCase()} has “${q}” in it.` : `${title} is empty for ${term}.`} /></div>}
      <Pagination page={page} count={total} perPage={PER} />
    </>
  );
}
