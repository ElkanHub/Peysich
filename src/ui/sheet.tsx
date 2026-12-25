"use client";
import { Suspense, createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "next/navigation";
import { ChevronRight, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { ConfirmButton } from "./confirm";
import { SubmitButton, onFlash } from "./feedback";
import { btnCls, btnGhostCls } from "./classes";

/* The side panel: where everything is filled in, on every page.
 *
 *   <Sheet id="add-book" label="Add a book" title="Add a book">
 *     <SheetForm action={…} save="Add book"> …fields… </SheetForm>
 *   </Sheet>
 *
 * It slides in from the right over the page you were on. Close is always top
 * right; Cancel and the save button are always along the bottom. It closes by
 * itself when the save went through, stays (with everything still typed in, and
 * the reason on top) when it did not, and asks before throwing typing away.
 * Escape and Android's back button close it, not the page. `?open=<id>` in an
 * address opens it, so search, setup steps and messages can lead straight in.
 * docs/LAYOUT.md has the rules. */

const Ctx = createContext<{ /** finished */ close: () => void; /** wants to leave: asks when something was typed */ ask: () => void; busy: boolean } | null>(null);
/** For a client form inside a panel that knows itself when it is finished. */
export const useSheet = () => useContext(Ctx);

type Look = "primary" | "ghost" | "danger" | "link" | "row" | "menu" | "none";
const LOOK: Record<Look, string> = {
  primary: btnCls, ghost: btnGhostCls,
  danger: cn(btnGhostCls, "text-danger"),
  link: "inline-flex min-h-9 items-center gap-1 text-[14.5px] font-medium text-primary hover:underline max-md:min-h-11",
  row: "flex min-h-[60px] w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-muted/50 active:bg-muted",
  menu: "flex min-h-11 w-full items-center px-4 text-left text-[15px] font-medium hover:bg-muted",
  none: "",
};

export function Sheet({ id, label, title, sub, children, look = "primary", rowTitle, rowSub, rowLead, rowEnd, className, wide, hold, onlyFromLink }: {
  /** unique on the page; also what `?open=` says */
  id: string;
  /** what the button that opens it says */ label?: ReactNode;
  title: string; sub?: ReactNode; children: ReactNode; look?: Look;
  /** look="row": the row's own words */ rowTitle?: ReactNode; rowSub?: ReactNode; rowLead?: ReactNode; rowEnd?: ReactNode;
  className?: string; /** for tables and pictures */ wide?: boolean;
  /** the form decides when it is done (useSheet().close) */ hold?: boolean;
  /** no button of its own: something else on the page links to ?open=<id> */ onlyFromLink?: boolean;
}) {
  const [open, setOpen] = useState(false);
  // a refused save can come back as a fresh page: open again where it was
  useEffect(() => onFlash((m) => { if (m.tone === "error" && sent?.id === id && !sent.back) { sent.back = m.text; setOpen(true); } }), [id]);
  return (
    <>
      <Suspense><FromAddress id={id} open={() => setOpen(true)} /></Suspense>
      {!onlyFromLink && (
        <button type="button" onClick={(e) => { if (look === "menu") e.currentTarget.closest("details")?.removeAttribute("open"); setOpen(true); }} aria-haspopup="dialog" className={cn(LOOK[look], className)}>
          {look === "row" ? <>
            {rowLead && <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-container text-[13px] font-semibold uppercase text-on-brand-container">{rowLead}</span>}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-semibold leading-tight">{rowTitle}</span>
              {rowSub && <span className="mt-0.5 block truncate text-[13.5px] text-muted-foreground">{rowSub}</span>}
            </span>
            {rowEnd && <span className="shrink-0 text-[14.5px]">{rowEnd}</span>}
            <ChevronRight size={16} className="shrink-0 text-faint" aria-hidden />
          </> : label}
        </button>
      )}
      {open && createPortal(<SheetBody id={id} title={title} sub={sub} wide={wide} hold={hold} done={() => setOpen(false)}>{children}</SheetBody>, document.body)}
    </>
  );
}

/** `?open=add-book` opens that panel once, then leaves the address clean. */
function FromAddress({ id, open }: { id: string; open: () => void }) {
  const want = useSearchParams().get("open") === id;
  useEffect(() => {
    if (!want) return;
    open();
    const p = new URLSearchParams(window.location.search); p.delete("open");
    window.history.replaceState(null, "", window.location.pathname + (p.size ? `?${p}` : ""));
    // `open` only sets state
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [want]);
  return null;
}

/** What a form holds, so it can be put back after the server said no (React
 *  empties a form once its action has run, whatever the answer was). */
const held = (f: HTMLFormElement) => [...f.elements].map((el) => {
  const e = el as HTMLInputElement;
  return e.type === "checkbox" || e.type === "radio" ? e.checked : e.type === "file" ? null : e.value;
});
function putBack(f: HTMLFormElement, was: (string | boolean | null)[]) {
  [...f.elements].forEach((el, i) => {
    const e = el as HTMLInputElement, v = was[i];
    if (v === null || v === undefined || e.type === "hidden" || e.tagName === "BUTTON") return;
    if (typeof v === "boolean") e.checked = v; else e.value = v;
  });
}

/** The save that was last sent from a panel, kept outside React: the page under it
 *  may be a new one by the time the answer arrives. */
let sent: { id: string; form: HTMLFormElement; nth: number; was: ReturnType<typeof held>; /** why it was refused */ back?: string } | null = null;

/** The panel itself, for the rare thing that opens it some other way (a timetable cell). */
export function SheetBody({ id, title, sub, wide, hold, still, done, children }: { id: string; title: string; sub?: ReactNode; wide?: boolean; hold?: boolean; /** it takes over from one that was open: no slide */ still?: boolean; done: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), body = useRef<HTMLDivElement>(null);
  const dirty = useRef(false), leaving = useRef(false);
  const [ask, setAsk] = useState(false), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);

  const shut = useCallback(() => {
    const d = ref.current;
    if (!d || leaving.current) return;
    leaving.current = true;
    d.classList.add("leaving");
    setTimeout(() => { d.close(); done(); }, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 170);
  }, [done]);
  const tryShut = useCallback(() => { if (busy) return; if (dirty.current) setAsk(true); else shut(); }, [busy, shut]);

  useEffect(() => {
    const d = ref.current!, y = document.documentElement.style.overflow;
    d.showModal();
    // the first thing to fill in, but only with a real keyboard: on a phone the
    // on-screen one would jump up before the person has read what this is
    if (window.matchMedia("(hover: hover)").matches) body.current?.querySelector<HTMLElement>("input:not([type=hidden]):not([type=file]):not([type=checkbox]):not([type=radio]):not([disabled]),select,textarea")?.focus({ preventScroll: true });
    document.documentElement.style.overflow = "hidden";
    return () => { document.documentElement.style.overflow = y; };
  }, []);

  // the answer to a save: refused keeps the panel and the typing, anything else is done
  useEffect(() => {
    const refuse = () => {
      const s = sent; if (!s?.back) return;
      const form = s.form.isConnected ? s.form : body.current?.querySelectorAll("form")[s.nth];
      setError(s.back); setBusy(false); dirty.current = true; sent = null;
      if (form) putBack(form, s.was);
      body.current?.scrollTo({ top: 0 });
    };
    if (sent?.id === id && sent.back) refuse();
    const finish = () => { sent = null; dirty.current = false; setBusy(false); shut(); };
    const off = onFlash((m) => {
      if (sent?.id !== id) return;
      if (m.tone === "error") { sent.back = m.text; refuse(); }
      else if (!hold) finish(); // the page came back new and took the form with it
    });
    // React empties a form when its action has finished, whatever the answer: that is
    // the one sign every form gives. The address carries a refusal; let it arrive first
    const b = ref.current!, over = () => {
      if (hold || sent?.id !== id) return;
      setTimeout(() => {
        const f = new URLSearchParams(window.location.search).get("flash");
        if (!sent || f === "error" || f?.startsWith("!")) return;
        finish();
      }, 80);
    };
    b.addEventListener("reset", over);
    return () => { off(); b.removeEventListener("reset", over); };
  }, [id, hold, shut]);

  return (
    <dialog ref={ref} aria-label={title} className={cn("sheet", wide && "sheet-wide", still && "sheet-still")}
      onCancel={(e) => { e.preventDefault(); tryShut(); }}
      onMouseDown={(e) => { if (e.target === ref.current) tryShut(); }}>
      <Ctx.Provider value={{ close: shut, ask: tryShut, busy }}>
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-border px-5 pb-3.5 pt-[calc(0.9rem+var(--sat))]">
          <div className="min-w-0 pt-1.5"><h2 className="text-[19px] font-bold leading-tight tracking-[-0.02em]">{title}</h2>{sub && <p className="mt-0.5 text-[14.5px] text-muted-foreground">{sub}</p>}</div>
          <button type="button" onClick={tryShut} className="flex h-11 shrink-0 items-center gap-1.5 rounded-md px-3 text-[14.5px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"><X size={18} aria-hidden /> Close</button>
        </header>
        <div ref={body} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden overscroll-contain px-5 pb-5 pt-4"
          onInput={(e) => { if ((e.target as Element).closest("form")) dirty.current = true; }}
          onSubmitCapture={(e) => {
            const form = e.target as HTMLFormElement;
            sent = { id, form, nth: [...body.current!.querySelectorAll("form")].indexOf(form), was: held(form) };
            setError(null); if (!hold) setBusy(true);
          }}>
          {error && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3.5 py-3 text-[15px] font-medium text-danger">{error}</p>}
          {children}
        </div>
        {ask && (
          <div role="alertdialog" aria-label="Not saved" className="absolute inset-x-0 bottom-0 z-10 border-t border-border bg-card px-5 pb-[calc(1rem+var(--sab))] pt-4 shadow-[var(--shadow-lg)]">
            <p className="text-[16px] font-semibold">You have not saved this</p>
            <p className="mt-0.5 text-[14.5px] text-muted-foreground">If you leave now, what you typed is lost.</p>
            <div className="mt-3.5 flex justify-end gap-2">
              <button type="button" onClick={shut} className={cn(btnGhostCls, "text-danger")}>Leave without saving</button>
              <button type="button" autoFocus onClick={() => setAsk(false)} className={btnCls}>Keep going</button>
            </div>
          </div>
        )}
      </Ctx.Provider>
    </dialog>
  );
}

/** The form in a panel: fields one under the other, and along the bottom, always in
 *  the same place, Cancel and the one button that does it. */
export function SheetForm({ action, save, pending = "Saving…", danger, confirm, children, className }: {
  action: (f: FormData) => void | Promise<void>; save: ReactNode; pending?: string; danger?: boolean;
  /** money, messages and locks ask once more (docs/SIMPLICITY_AUDIT.md §4) */
  confirm?: { title: string; body?: ReactNode; label: string }; children?: ReactNode; className?: string;
}) {
  return (
    <form action={action} className="flex flex-1 flex-col">
      <div className={cn("flex flex-1 flex-col gap-4 pb-5", className)}>{children}</div>
      <SheetFoot save={save} pending={pending} danger={danger} confirm={confirm} />
    </form>
  );
}

export function SheetFoot({ save, pending = "Saving…", danger, confirm, disabled }: { save: ReactNode; pending?: string; danger?: boolean; disabled?: boolean; confirm?: { title: string; body?: ReactNode; label: string } }) {
  const s = useSheet(), look = danger ? cn(btnCls, "!bg-danger hover:!bg-danger") : btnCls;
  return (
    <div className="sticky -bottom-5 z-[1] -mx-5 -mb-5 flex justify-end gap-2 border-t border-border bg-card px-5 pb-[calc(0.9rem+var(--sab))] pt-3.5">
      {s && <button type="button" onClick={s.ask} disabled={s.busy} className={btnGhostCls}>Cancel</button>}
      {confirm
        ? <ConfirmButton title={confirm.title} body={confirm.body} confirmLabel={confirm.label} danger={danger} disabled={disabled || s?.busy} className={cn(look, "max-sm:flex-1")}>{save}</ConfirmButton>
        : <SubmitButton className={cn(look, "max-sm:flex-1")} pendingText={pending} disabled={disabled || s?.busy}>{save}</SubmitButton>}
    </div>
  );
}

/** Taking something away, at the end of the panel that changes it: a red word,
 *  never beside Save, that says what goes with it before anything happens. */
export function SheetRemove({ action, label, title, body, confirm = "Remove it", children }: {
  action: (f: FormData) => void | Promise<void>; label: string; title: string; body: ReactNode; confirm?: string;
  /** something to tick when more than this goes with it */ children?: ReactNode;
}) {
  const [host, setHost] = useState<Element | null>(null);
  return (
    <div>
      <button type="button" onClick={(e) => setHost(e.currentTarget.closest("dialog"))} className="-ml-2 inline-flex min-h-11 items-center rounded-md px-2 text-[14.5px] font-medium text-danger hover:bg-danger-soft">{label}</button>
      {host && createPortal(
        <div role="alertdialog" aria-label={title} className="absolute inset-x-0 bottom-0 z-10 border-t border-border bg-card px-5 pb-[calc(1rem+var(--sab))] pt-4 shadow-[var(--shadow-lg)]">
          <form action={action} onReset={() => setHost(null)}>
            <p className="text-[16px] font-semibold">{title}</p>
            <div className="mt-0.5 text-[14.5px] text-muted-foreground">{body}</div>
            {children && <div className="mt-3">{children}</div>}
            <div className="mt-3.5 flex justify-end gap-2">
              <button type="button" autoFocus onClick={() => setHost(null)} className={btnGhostCls}>Keep it</button>
              <SubmitButton className={cn(btnCls, "!bg-danger")} pendingText="Removing…">{confirm}</SubmitButton>
            </div>
          </form>
        </div>, host)}
    </div>
  );
}
