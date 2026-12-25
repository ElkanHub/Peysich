/* The look of the controls, on their own so that anything may use them while
 * modules are still loading (the kit itself opens the side panel). */
export const inputCls =
  "w-full rounded-md border border-border bg-card px-3 py-2 text-sm max-md:min-h-11 shadow-[var(--shadow-sm)] outline-none transition-colors placeholder:text-faint focus:border-primary focus:ring-2 focus:ring-ring/25";
export const btnCls =
  "inline-flex h-9 max-md:h-11 max-md:text-[15px] items-center justify-center gap-1.5 rounded-full bg-primary px-4.5 text-sm font-semibold text-primary-foreground shadow-[var(--shadow-sm)] transition-all hover:bg-brand-strong active:scale-[.98] disabled:pointer-events-none disabled:opacity-55";
export const btnGhostCls =
  "inline-flex h-9 max-md:h-11 max-md:text-[15px] items-center justify-center gap-1.5 rounded-full border border-border bg-card px-4 text-sm font-medium shadow-[var(--shadow-sm)] transition-colors hover:border-border-strong hover:bg-muted";
export const btnDangerCls =
  "inline-flex h-9 max-md:h-11 max-md:text-[15px] items-center justify-center rounded-full bg-danger px-4.5 text-sm font-semibold text-white shadow-[var(--shadow-sm)] transition-opacity hover:opacity-90";
