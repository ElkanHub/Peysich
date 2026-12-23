import Link from "next/link";
import { CalendarRange } from "lucide-react";
import { fmtKey, inWords, type Upcoming } from "@/core/term-phase";
import { Card } from "./kit";

/** The term plan's next dates, the same card on every home. Whoever may set
 *  them gets the link to change them. */
export function KeyDates({ rows, edit, className }: { rows: Upcoming[]; edit?: boolean; className?: string }) {
  if (!rows.length && !edit) return null;
  return (
    <Card className={className}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold"><CalendarRange size={15} className="text-primary" /> Dates ahead</h2>
        <Link href={edit ? "/calendar/plan" : "/calendar"} className="text-[14px] font-medium text-primary">{edit ? "Term plan →" : "Calendar →"}</Link>
      </div>
      <ul className="mt-2.5 space-y-2 text-[14px]">
        {rows.slice(0, 5).map((r) => (
          <li key={r.label} className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 font-medium">{r.label}</span>
            <span className="shrink-0 text-muted-foreground" data-nums="">{r.now ? inWords(r) === "today" ? "Today" : "On now" : `${fmtKey(r.date)} · ${inWords(r)}`}</span>
          </li>
        ))}
        {rows.length === 0 && <li className="text-muted-foreground">No dates ahead yet.</li>}
      </ul>
    </Card>
  );
}
