"use client";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** What the account needs to say, in one line each. Reminders (`quiet`) keep to
 *  Home, so they never push a page's own work down; what stops work shows everywhere. */
export type Notice = {
  key: string; tone: "brand" | "warning" | "danger" | "muted";
  /** the fact, then one short line of what it means */
  text: string; more?: string;
  href?: string; go?: string; quiet?: boolean;
  /** pages (first path segment) where a quiet one belongs too */
  also?: string[];
  /** everywhere except Home, which already shows it in full */
  away?: boolean;
};

const TONES = {
  brand: "bg-brand-soft text-foreground", warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger", muted: "bg-muted text-foreground",
};

export function Notices({ items }: { items: Notice[] }) {
  const at = usePathname().split("/").filter(Boolean)[0] ?? "";
  const shown = items.filter((n) => !(n.away && at === "")).filter((n) => !n.quiet || at === "" || n.also?.includes(at));
  if (!shown.length) return null;
  return (
    <div className="relative z-10 mb-3 space-y-2 print:hidden">
      {shown.map((n) => {
        const cls = cn("flex min-h-10 items-center gap-2 rounded-md px-3.5 py-2 text-[14px] leading-snug shadow-[var(--shadow-sm)]", TONES[n.tone]);
        const body = <><span className="min-w-0 flex-1"><b>{n.text}</b>{n.more && <span className="text-foreground/80"> {n.more}</span>}</span>
          {n.go && <span className="flex shrink-0 items-center font-semibold">{n.go}<ChevronRight size={15} /></span>}</>;
        return n.href ? <Link key={n.key} href={n.href} className={cls}>{body}</Link> : <p key={n.key} className={cls}>{body}</p>;
      })}
    </div>
  );
}
