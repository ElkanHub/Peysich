"use client";
import { Printer } from "lucide-react";
import { btnGhostCls } from "@/ui/kit";

const T: Record<string, [string, string]> = {
  P: ["✓", "p"], L: ["L", "l"], A: ["A", "a"], "-": ["–", "n"], H: ["", "h"], ".": ["", ""],
};

/** The digital version of the class attendance book schools keep for GES: a
 *  row per child, weeks across the top, the tally at the end. Each child
 *  arrives as one short string of marks and is drawn here, so a whole term of
 *  sixty children is a small download. */
export function FullBook({ days, rows }: { days: string[]; rows: string[][] }) {
  const weeks = Math.ceil(days.length / 5);
  const here = days.map((_, i) => { const on = rows.filter((r) => "PL".includes(r[1][i])).length; return on + rows.filter((r) => r[1][i] === "A").length ? on : ""; });
  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3 print:hidden">
        <p className="text-[14px] text-muted-foreground">The whole term as the paper book. <span className="sm:hidden">Swipe sideways, or use Week for one week at a time.</span></p>
        <button type="button" onClick={() => window.print()} className={btnGhostCls + " max-sm:hidden"}><Printer size={15} /> Print</button>
      </div>
      <div className="att-book overflow-x-auto rounded-lg bg-card shadow-[var(--shadow-md)]">
        <table data-nums="">
          <thead>
            <tr><th rowSpan={3}>Name</th>{Array.from({ length: weeks }, (_, w) => <th key={w} colSpan={5}>Week {w + 1}</th>)}<th colSpan={3} rowSpan={2}>Term</th></tr>
            <tr>{days.map((d, i) => <th key={d}>{"MTWTF"[i % 5]}</th>)}</tr>
            <tr>{days.map((d) => <th key={d} title={d}>{Number(d.slice(8))}</th>)}<th>In</th><th>Abs</th><th>%</th></tr>
          </thead>
          <tbody>
            {rows.map(([name, marks], r) => {
              let on = 0, abs = 0;
              for (const m of marks) if (m === "A") abs++; else if (m === "P" || m === "L") on++;
              return (
                <tr key={r}><th scope="row">{name}</th>
                  {[...marks].map((m, i) => <td key={i} className={T[m][1]}>{T[m][0]}</td>)}
                  <td className="s">{on}</td><td className="s">{abs}</td><td className="s">{on + abs ? Math.round((on / (on + abs)) * 100) : "–"}</td></tr>
              );
            })}
          </tbody>
          <tfoot><tr><th scope="row">In school</th>{here.map((n, i) => <td key={i}>{n}</td>)}<td colSpan={3} /></tr></tfoot>
        </table>
      </div>
    </div>
  );
}
