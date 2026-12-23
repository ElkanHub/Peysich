"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarRange, Check, ChevronDown, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export type PickTerm = { id: string; name: string; year: string; state: string };

/** Which term this page is showing — one control, the same on every page that
 *  keeps records. The arrows step a term back or forward; the name opens the
 *  years. It stays one line whether the school has three terms or thirty.
 *  `terms` come newest first; `drop` names URL parts that belong to the old
 *  term (a week, a page) and must not follow. */
export function TermPicker({ terms, active, drop = [], className }: {
  terms: PickTerm[]; active: string; drop?: string[]; className?: string;
}) {
  const router = useRouter(), path = usePathname(), sp = useSearchParams();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const i = terms.findIndex((t) => t.id === active);
  const now = terms[i];
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("keydown", key); window.addEventListener("pointerdown", out);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("pointerdown", out); };
  }, [open]);
  if (!now) return null;
  const go = (t?: PickTerm) => {
    if (!t) return;
    const p = new URLSearchParams(sp.toString());
    p.set("t", t.id); for (const k of drop) p.delete(k);
    setOpen(false);
    start(() => router.push(`${path}?${p}`, { scroll: false }));
  };
  const years = [...new Set(terms.map((t) => t.year))];
  const step = "flex h-10 w-10 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:text-foreground disabled:opacity-25";
  return (
    <div ref={box} className={cn("relative inline-block max-sm:w-full", className)}>
      <div className="flex items-center rounded-lg bg-card shadow-[var(--shadow-sm)]">
        <button type="button" aria-label="Earlier term" disabled={pending || i >= terms.length - 1} onClick={() => go(terms[i + 1])} className={step}><ChevronLeft size={18} /></button>
        <button type="button" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}
          className="flex h-10 min-w-0 flex-1 items-center justify-center gap-2 border-x border-border px-3.5 text-[14.5px]">
          {pending ? <Loader2 size={15} className="animate-spin text-primary" /> : <CalendarRange size={15} className="text-primary" />}
          <span className="truncate"><b className="font-semibold">{now.name}</b> <span className="text-muted-foreground" data-nums="">{now.year}</span></span>
          <ChevronDown size={15} className={cn("shrink-0 text-faint transition-transform", open && "rotate-180")} />
        </button>
        <button type="button" aria-label="Later term" disabled={pending || i <= 0} onClick={() => go(terms[i - 1])} className={step}><ChevronRight size={18} /></button>
      </div>
      {open && (
        <>
          <div className="fixed inset-0 z-40 bg-ink/45 sm:hidden" onPointerDown={() => setOpen(false)} />
          <div role="listbox" aria-label="Choose a term"
            className="z-50 overflow-y-auto overscroll-contain bg-card p-4 shadow-[var(--shadow-lg)] max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:max-h-[70dvh] max-sm:rounded-t-2xl max-sm:pb-[calc(1.25rem+var(--sab))] sm:absolute sm:left-0 sm:mt-1.5 sm:max-h-96 sm:w-80 sm:rounded-lg sm:border sm:border-border">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-border-strong sm:hidden" />
            {years.map((y) => (
              <div key={y} className="mb-3 last:mb-0">
                <p className="mb-1.5 text-[13px] font-medium text-muted-foreground" data-nums="">{y}</p>
                <div className="grid grid-cols-3 gap-2">
                  {[...terms].reverse().filter((t) => t.year === y).map((t) => (
                    <button key={t.id} type="button" role="option" aria-selected={t.id === active} onClick={() => go(t)}
                      className={cn("flex h-11 items-center justify-center gap-1.5 rounded-md border text-[14px] font-medium transition-colors",
                        t.id === active ? "border-primary bg-brand-container text-on-brand-container" : "border-border hover:bg-muted")}>
                      {t.id === active && <Check size={14} />}{t.name}
                      {(t.state === "open" || t.state === "ended") && <i aria-label="this term" className="h-1.5 w-1.5 rounded-full bg-success" />}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
