import type { ReactNode } from "react";
import { ChevronDown, Ellipsis } from "lucide-react";
import { cn } from "@/lib/utils";
import { PhoneBack } from "./phone-back";
import { btnGhostCls } from "./kit";

/* The page of one person (a child, a parent, a teacher) in the same shape every
   time: who they are and the two or three things you came to do; then facts; and
   the forms stay folded until someone wants to change something. */

export function PersonHeader({ name, photoUrl, sub, note, actions, more }: {
  name: string; photoUrl?: string | null; sub?: ReactNode; /** left, finished: anything but active */ note?: ReactNode;
  actions?: ReactNode; /** the rarely used ones, behind "More" */ more?: ReactNode;
}) {
  return (
    <div className="mb-5">
      <div className="flex items-center gap-3.5">
        <PhoneBack />
        <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-container text-[19px] font-semibold uppercase text-on-brand-container">
          {photoUrl
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={photoUrl} alt="" className="h-full w-full object-cover" />
            : name.split(" ").filter(Boolean).map((w) => w[0]).filter((_, i, a) => i === 0 || i === a.length - 1).join("")}
        </span>
        <div className="min-w-0">
          <h1 className="text-[22px] font-bold leading-tight tracking-[-0.028em]">{name}</h1>
          {sub && <p className="mt-0.5 text-[14.5px] text-muted-foreground">{sub}</p>}
          {note}
        </div>
      </div>
      {(actions || more) && (
        <div className="mt-4 flex flex-wrap items-center gap-2 max-sm:[&>a]:px-3 max-sm:[&_summary]:px-3">
          {actions}
          {more && (
            <details className="group relative">
              <summary className={cn(btnGhostCls, "cursor-pointer list-none [&::-webkit-details-marker]:hidden")}><Ellipsis size={17} /> More</summary>
              <div className="absolute right-0 z-20 mt-1.5 w-64 overflow-hidden rounded-lg border border-border bg-card py-1 shadow-[var(--shadow-lg)] sm:left-0 sm:right-auto [&_a]:flex [&_a]:min-h-11 [&_a]:items-center [&_a]:px-4 [&_a]:text-[15px] [&_a]:font-medium hover:[&_a]:bg-muted">{more}</div>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

/** What is known, one line each. What is not is named once, not a column of dashes. */
export function Facts({ rows, missing }: { rows: [label: string, value: ReactNode][]; /** what to do about the gaps */ missing?: ReactNode }) {
  const known = rows.filter(([, v]) => v !== null && v !== undefined && v !== ""), gaps = rows.filter((r) => !known.includes(r)).map(([l]) => l);
  return (
    <>
      {known.length > 0 && (
        <dl className="mt-2 divide-y divide-border">
          {known.map(([l, v]) => (
            <div key={l} className="flex justify-between gap-4 py-2 text-[15px]"><dt className="shrink-0 text-muted-foreground">{l}</dt><dd className="min-w-0 break-words text-right font-medium">{v}</dd></div>
          ))}
        </dl>
      )}
      {gaps.length > 0 && missing !== null && (
        <p className="mt-2 text-[14px] text-muted-foreground">Not filled in: {gaps.join(", ").toLowerCase()}. {missing}</p>
      )}
    </>
  );
}

/** A form folded into one row until it is wanted. */
export function Fold({ title, hint, children, open }: { title: ReactNode; hint?: ReactNode; children: ReactNode; open?: boolean }) {
  return (
    <details open={open} className="group border-b border-border last:border-b-0">
      <summary className="flex min-h-13 cursor-pointer select-none items-center justify-between gap-3 py-2 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0"><span className="block text-[15.5px] font-medium">{title}</span>{hint && <span className="block truncate text-[13.5px] text-muted-foreground">{hint}</span>}</span>
        <ChevronDown size={16} className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="pb-4 pt-1">{children}</div>
    </details>
  );
}
