"use client";
import { SoftLink } from "@/ui/soft-link";
import { MARK } from "./marks";

type Day = { name: string; n: number; today: boolean; off: string | null };

/** One week of one class: a row a child, five days that fit any phone. A row
 *  is [child id, name, five letters]; the name opens the child. */
export function WeekTable({ rows, days, base }: { rows: string[][]; days: Day[]; base: string }) {
  return (
    <table className="w-full table-fixed text-[14.5px]" data-nums="">
      <thead>
        <tr className="border-b border-border text-[12.5px] text-muted-foreground">
          <th className="px-4 py-2 text-left font-medium">{rows.length} children</th>
          {days.map((d, i) => (
            <th key={i} title={d.off ?? undefined} className={`w-10 py-2 text-center font-medium last:w-12 last:pr-2 sm:w-16 sm:last:w-16 ${d.today ? "text-primary" : ""}`}>{d.name}<span className="block text-[11.5px]">{d.n}</span></th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(([id, name, marks]) => (
          <tr key={id} className="border-b border-border last:border-0">
            <td className="px-4"><SoftLink prefetch={false} href={`${base}&s=${id}`} className="block truncate py-2.5 font-medium hover:text-primary">{name}</SoftLink></td>
            {[...marks].map((m, i) => (
              <td key={i} className="p-0.5 text-center last:pr-2.5"><span role="img" aria-label={`${days[i].name}: ${MARK[m].say}`} className={`mx-auto flex h-8 items-center justify-center rounded ${MARK[m].c}`}>{MARK[m].t}</span></td>
            ))}
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="border-t border-border text-[13px] text-muted-foreground">
          <td className="px-4 py-2.5">In school</td>
          {days.map((d, i) => {
            const here = rows.filter((r) => "PL".includes(r[2][i])).length, seen = here + rows.filter((r) => r[2][i] === "A").length;
            return <td key={i} className="text-center font-medium">{seen ? here : d.off ? "off" : ""}</td>;
          })}
        </tr>
      </tfoot>
    </table>
  );
}
