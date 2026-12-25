"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LifeBuoy, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import type { HowTo, Section } from "./steps";
import { Rich } from "./rich";
import { SheetBody } from "@/ui/sheet";

type ForPage = typeof import("./steps").forPage;
/** The steps are 40 KB of text — fetched the first time the panel opens,
 *  not on every page load. */
let forPage: ForPage | null = null;

/** Opens the page's own steps from anywhere: the top bar on a desktop, the
 *  words under the heading on a phone. */
export function HowToButton() {
  return (
    <button type="button" onClick={openHowTo} aria-haspopup="dialog"
      className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card pl-3 pr-3.5 text-[14px] font-semibold shadow-[var(--shadow-sm)] transition-colors hover:bg-muted">
      <LifeBuoy size={16} className="text-primary" /> Show me how
    </button>
  );
}
export const openHowTo = () => window.dispatchEvent(new Event("schoolspec:howto"));

/** Under every page heading on a phone, in the same place: what is this page, how do I use it. */
export function HowToWords() {
  return (
    <button type="button" onClick={openHowTo} className="-my-1.5 inline-flex min-h-8 items-center gap-1 whitespace-nowrap py-1.5 text-[14px] font-medium text-primary lg:hidden print:hidden">
      <LifeBuoy size={14} /> Show me how
    </button>
  );
}

/** The panel itself, once per app: only the steps that belong to the page you
 *  are on, and at the bottom the way to every step. */
export function HowToPanel({ role }: { role: string }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(!!forPage);
  const sections: Section[] = loaded && forPage ? forPage(role, pathname) : [];

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener("schoolspec:howto", show);
    return () => window.removeEventListener("schoolspec:howto", show);
  }, []);
  useEffect(() => {
    if (!open) return;
    if (!forPage) import("./steps").then((m) => { forPage = m.forPage; setLoaded(true); });
  }, [open]);
  // a new page closes the panel — tracked by comparing, not by an effect
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) { setSeenPath(pathname); setOpen(false); setOpenId(null); }

  if (role === "platform_admin" || !open) return null;
  const items = sections.flatMap((s) => s.items);
  const first = sections[0];

  return (
    <SheetBody id="howto" title="Show me how" sub="What you can do on this page." done={() => setOpen(false)}>
      <div className="-mx-5 -mt-4">
            {!loaded ? (
              <p className="px-4 py-5 text-[15px] text-muted-foreground">Loading…</p>
            ) : items.length === 0 ? (
              <p className="px-4 py-5 text-[15px] text-muted-foreground">Nothing to do here but read. Every step for the whole app is one tap below.</p>
            ) : (
              <ul className="divide-y divide-border">
                {items.map((it) => <Item key={it.id} it={it} open={openId === it.id} onToggle={() => setOpenId(openId === it.id ? null : it.id)} />)}
              </ul>
            )}

            <div className="border-t border-border bg-muted/50 px-4 py-3">
              <Link href={`/help${first ? `#${first.key}` : ""}`} onClick={() => setOpen(false)}
                className="flex h-11 items-center justify-center rounded-full border border-border bg-card text-[15px] font-semibold hover:bg-muted">
                See every step, top to bottom →
              </Link>
              <button type="button" onClick={() => { setOpen(false); window.dispatchEvent(new Event("schoolspec:tour")); }}
                className="mt-2 block w-full text-center text-[14px] font-medium text-muted-foreground hover:text-foreground">
                Show me around the app instead
              </button>
            </div>
      </div>
    </SheetBody>
  );
}

function Item({ it, open, onToggle }: { it: HowTo; open: boolean; onToggle: () => void }) {
  return (
    <li>
      <button type="button" onClick={onToggle} aria-expanded={open}
        className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-muted/60">
        <span className="min-w-0 flex-1">
          <span className="block text-[16px] font-semibold leading-snug">{it.title}</span>
          <span className="mt-0.5 block text-[14px] text-muted-foreground">{it.why}</span>
        </span>
        <ChevronDown size={18} className={cn("mt-1 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && <Steps it={it} className="px-4 pb-4" />}
    </li>
  );
}

/** The steps themselves — shared with the /help page so they read the same. */
export function Steps({ it, className }: { it: HowTo; className?: string }) {
  return (
    <div className={cn("text-[15.5px] leading-relaxed", className)}>
      <p className="text-[14px] font-medium text-muted-foreground">Where: {it.where}</p>
      <ol className="mt-2 space-y-2">
        {it.steps.map((s, i) => (
          <li key={i} className="flex gap-3">
            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[13px] font-bold text-primary">{i + 1}</span>
            <span><Rich text={s} /></span>
          </li>
        ))}
      </ol>
      {it.then && <p className="mt-3 rounded-lg bg-success-soft px-3 py-2 text-[14.5px] text-success"><Rich text={it.then} /></p>}
      {it.note && <p className="mt-2 text-[14px] text-muted-foreground"><Rich text={it.note} /></p>}
    </div>
  );
}
