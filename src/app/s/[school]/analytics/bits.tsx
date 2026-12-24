import type { ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronRight, Minus } from "lucide-react";
import { Card, Row, RowList } from "@/ui/kit";
import { SoftLink } from "@/ui/soft-link";
import { cn } from "@/lib/utils";
import { avgOf, type Kid } from "@/modules/analytics/math";
import type { Cls, Facts } from "@/modules/analytics/facts";

/** Everything a section needs: the part of the school being looked at (`f`), the
 *  same part a term earlier (`prev`), and how to link to a closer look. */
export type View = {
  slug: string; school: { id: string; settings: unknown }; f: Facts; prev: Facts | null; scope: string; one: Cls | null;
  subject: string | null; subjectName: (id: string) => string; by: string; list: string; page: number;
  /** a link to this same view with something changed; null takes a choice away */
  go: (change: Record<string, string | null>) => string;
};

/** A percent in words a person can trust: 837 of 840 is not "100%". */
export const pc = (v: number | null | undefined) =>
  v === null || v === undefined ? "—" : v > 0 && v < 1 ? "under 1%" : v < 100 && v >= 99.5 ? "99%" : `${Math.round(v)}%`;
export const first = (s: string) => s.split(" ")[0];

/** "2 up on last term". Good news is not always up: `lower` says a fall is the good way. */
export function Change({ now, was, unit = "", lower, short, against = "last term" }: { now: number | null; was: number | null | undefined; unit?: string; lower?: boolean; /** for a narrow row */ short?: boolean; against?: string }) {
  if (now === null || was === null || was === undefined) return null;
  // less than a point either way is the same: colouring it would be noise
  const d = Math.abs(now - was) < 0.75 ? 0 : Math.round(now) - Math.round(was), Icon = d > 0 ? ArrowUp : d < 0 ? ArrowDown : Minus;
  return (
    <span className={cn("inline-flex items-center gap-1 text-[13.5px]", d === 0 ? "text-muted-foreground" : (d > 0) !== !!lower ? "text-success" : "text-danger")} data-nums="">
      <Icon size={13} strokeWidth={2.4} aria-hidden />{d === 0 ? `Same as ${against}` : short ? `${Math.abs(d)}${unit} on ${against}` : `${Math.abs(d)}${unit} ${d > 0 ? "more" : "less"} than ${against}`}
    </span>
  );
}

/** The one number of a section, big, with what it is being compared to. */
export function Headline({ value, label, children, aside }: { value: string; label: string; children?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div>
        {value === "—"
          ? <p className="text-[20px] font-semibold text-muted-foreground">Nothing yet</p>
          : <><p className="text-[42px] font-bold leading-none tracking-[-0.035em]" data-nums="">{value}</p><p className="mt-1.5 text-[15px]">{label}</p></>}
        {children && <div className="mt-0.5">{children}</div>}
      </div>
      {aside}
    </div>
  );
}

export function Panelled({ title, sub, children, className, id }: { title: string; sub?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <Card id={id} className={cn("mb-4 scroll-mt-20 max-sm:p-4", className)}>
      <h2 className="text-[16.5px] font-semibold">{title}</h2>
      {sub && <p className="mt-0.5 text-[14px] text-muted-foreground">{sub}</p>}
      <div className="mt-3.5">{children}</div>
    </Card>
  );
}

/** The same question asked another way: by class, by day, by family. */
export function ByPick({ options, active, href }: { options: [key: string, label: string][]; active: string; href: (k: string) => string }) {
  if (options.length < 2) return null;
  return (
    <nav aria-label="Break it down by" className="chip-row mb-3 flex w-fit max-w-full gap-1 rounded-lg bg-muted p-1">
      {options.map(([k, l]) => (
        <SoftLink key={k} href={href(k)} aria-current={k === active ? "true" : undefined}
          className={cn("flex min-h-9 items-center rounded-md px-3.5 text-[14px] font-medium max-md:min-h-10", k === active ? "bg-card shadow-[var(--shadow-sm)]" : "text-muted-foreground hover:text-foreground")}>{l}</SoftLink>
      ))}
    </nav>
  );
}

export type Bar = { key: string; label: string; sub?: ReactNode; v: number | null; show: string; note?: ReactNode; href?: string; tone?: "data" | "danger" | "warning" | "success" };
const FILL = { data: "bg-data", danger: "bg-danger", warning: "bg-warning", success: "bg-success" };

/** Rows with a bar under each name; the whole row opens the closer look. Bars start
 *  at nothing, so twice the length is twice the amount. */
export function Bars({ rows, max, empty = "Nothing recorded yet." }: { rows: Bar[]; max?: number; empty?: string }) {
  const top = max ?? Math.max(0.0001, ...rows.map((r) => r.v ?? 0));
  if (!rows.length) return <p className="text-[15px] text-muted-foreground">{empty}</p>;
  return (
    <ul className="-mx-2">
      {rows.map((r) => {
        const body = (
          <>
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate text-[15px] font-medium">{r.label}</span>
                <span className="shrink-0 text-[15px] font-semibold" data-nums="">{r.show}</span>
              </span>
              <span className="mt-1.5 block h-2 rounded-r-full bg-muted"><i className={cn("block h-full rounded-r-[4px]", FILL[r.tone ?? "data"])} style={{ width: r.v ? `${Math.max(1, Math.min(100, (r.v / top) * 100))}%` : 0 }} /></span>
              {(r.sub || r.note) && <span className="mt-1 flex justify-between gap-3 text-[13.5px] text-muted-foreground" data-nums=""><span className="min-w-0 truncate">{r.sub}</span>{r.note && <span className="shrink-0">{r.note}</span>}</span>}
            </span>
            {r.href && <ChevronRight size={16} className="shrink-0 text-faint" aria-hidden />}
          </>
        );
        const cls = "flex min-h-14 items-center gap-2 rounded-md px-2 py-2";
        return <li key={r.key}>{r.href ? <SoftLink href={r.href} className={cn(cls, "hover:bg-muted/60 active:bg-muted")}>{body}</SoftLink> : <div className={cls}>{body}</div>}</li>;
      })}
    </ul>
  );
}

/** One bar cut into its parts, and under it the parts as buttons that list who is in each. */
export function Parts({ parts, active }: { parts: { key: string; label: string; n: number; sub?: string; fill: string; href: string }[]; active?: string }) {
  const all = Math.max(1, parts.reduce((a, p) => a + p.n, 0));
  return (
    <>
      <div aria-hidden className="flex h-4 gap-0.5">
        {parts.filter((p) => p.n).map((p) => <i key={p.key} className={cn("block h-full min-w-1 first:rounded-l-[4px] last:rounded-r-[4px]", p.fill)} style={{ width: `${(p.n / all) * 100}%` }} />)}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 lg:grid-cols-4">
        {parts.map((p) => (
          <SoftLink key={p.key} href={p.href} aria-current={p.key === active ? "true" : undefined}
            className={cn("flex min-h-14 items-start gap-2.5 rounded-md border px-3 py-2.5 hover:bg-muted/60", p.key === active ? "border-primary bg-brand-soft" : "border-border")}>
            <i aria-hidden className={cn("mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full", p.fill)} />
            <span className="min-w-0"><span className="block text-[15px] leading-tight"><b data-nums="">{p.n}</b> {p.label}</span>{p.sub && <span className="block text-[13.5px] text-muted-foreground" data-nums="">{p.sub}</span>}</span>
          </SoftLink>
        ))}
      </div>
    </>
  );
}

/** Standing columns, for things with an order: days of the week, bands of marks. */
export function Columns({ bins }: { bins: { label: string; v: number | null; show: string; tone?: Bar["tone"] }[] }) {
  const top = Math.max(0.0001, ...bins.map((b) => b.v ?? 0));
  return (
    <div className="flex items-end gap-2 border-b border-border" data-nums="">
      {bins.map((b) => (
        <div key={b.label} className="flex min-w-0 flex-1 flex-col items-center">
          <span className="mb-1 text-[13.5px] font-semibold">{b.show}</span>
          <i aria-hidden className={cn("block w-full max-w-12 rounded-t-[4px]", FILL[b.tone ?? "data"])} style={{ height: b.v ? Math.max(3, (b.v / top) * 110) : 0 }} />
          <span className="-mb-6 mt-0 translate-y-1.5 whitespace-nowrap text-[13px] text-muted-foreground">{b.label}</span>
        </div>
      ))}
    </div>
  );
}

const PER = 20;
/** The names behind a number. Chips choose which children; a row opens the child. */
export function Names<T extends { k: Kid }>({ v, title, chips, rows, line, end, tab, none }: {
  v: View; title: string; chips: [key: string, label: string, n: number][]; rows: T[];
  line: (x: T) => ReactNode; end?: (x: T) => ReactNode; /** which part of the child's page to open */ tab?: string; none: string;
}) {
  const shown = rows.slice(0, v.page * PER), cls = new Map(v.f.classes.map((c) => [c.id, c.name]));
  return (
    <section id="names" className="scroll-mt-20">
      <h2 className="mb-2.5 mt-6 text-[16.5px] font-semibold">{title}</h2>
      <nav aria-label="Which children" className="chip-row mb-3 flex flex-wrap gap-2">
        {chips.map(([k, l, n]) => (
          <SoftLink key={k} href={v.go({ l: k, p: null })} aria-current={k === v.list ? "true" : undefined}
            className={cn("inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-[14px] font-medium", k === v.list ? "border-transparent bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted")}>
            {l} <span className="opacity-75" data-nums="">{n}</span>
          </SoftLink>
        ))}
      </nav>
      {shown.length ? (
        <RowList>
          {shown.map((x) => <Row key={x.k.id} href={`/students/${x.k.id}${tab ? `?tab=${tab}` : ""}`} title={x.k.name}
            sub={<>{v.one ? null : <>{cls.get(x.k.classId)} · </>}{line(x)}</>}
            trailing={end ? <><span className="text-[15px] font-semibold" data-nums="">{end(x)}</span><ChevronRight size={16} className="text-faint" aria-hidden /></> : undefined} />)}
        </RowList>
      ) : <Card className="text-[15px] text-muted-foreground">{none}</Card>}
      {rows.length > shown.length && (
        <SoftLink href={v.go({ p: String(v.page + 1) })} className="mt-3 flex min-h-11 items-center justify-center rounded-lg border border-border bg-card text-[14.5px] font-medium hover:bg-muted">Show more ({rows.length - shown.length} left)</SoftLink>
      )}
    </section>
  );
}

export const byAvg = (a: { k: Kid }, b: { k: Kid }) => (avgOf(a.k) ?? 101) - (avgOf(b.k) ?? 101);
