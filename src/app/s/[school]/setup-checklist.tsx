import Link from "next/link";
import { Check } from "lucide-react";
import type { SetupStep } from "@/core/setup";
import { Card, btnCls, btnGhostCls } from "@/ui/kit";
import { cn } from "@/lib/utils";

/** A new school's Home: one step at a time, in the order that works. The next
 *  one is open with its button; the rest wait their turn in the list. */
export function SetupGuide({ steps, installation }: {
  steps: SetupStep[];
  /** "offer": say we can do it for them · "arranged": we are coming to do it */
  installation?: "offer" | "arranged" | null;
}) {
  const next = steps.find((s) => !s.done);
  const done = steps.filter((s) => s.done).length;
  return (
    <>
      <div className="mb-4 flex items-center gap-3">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done} aria-label="Setup">
          <div className="h-full rounded-full bg-success transition-all" style={{ width: `${Math.max(3, (done / steps.length) * 100)}%` }} />
        </div>
        <span className="text-[14px] font-medium text-muted-foreground" data-nums="">{done} of {steps.length} done</span>
      </div>
      <Card className="p-0">
        <ol className="divide-y divide-border">
          {steps.map((s, i) => {
            const open = s === next;
            const dot = (
              <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[14px] font-semibold",
                s.done ? "bg-success-soft text-success" : open ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")} data-nums="">
                {s.done ? <Check size={16} strokeWidth={2.6} /> : i + 1}
              </span>
            );
            if (open) return (
              <li key={s.key} className="flex gap-3.5 px-4 py-4">
                {dot}
                <div className="min-w-0 flex-1">
                  <h2 className="pt-1 text-[18px] font-semibold leading-tight">{s.label}</h2>
                  <p className="mt-1.5 text-[15px] text-muted-foreground">{s.why}</p>
                  <div className="mt-3.5 flex flex-wrap gap-2">
                    <Link href={s.href} className={btnCls}>{s.go}</Link>
                    {s.or && <Link href={s.or.href} className={btnGhostCls}>{s.or.label}</Link>}
                  </div>
                </div>
              </li>
            );
            return (
              <li key={s.key}>
                <Link href={s.href} className="flex min-h-14 items-center gap-3.5 px-4 py-2.5 hover:bg-muted/50 active:bg-muted">
                  {dot}<span className={cn("text-[15.5px]", s.done ? "text-muted-foreground" : "font-medium")}>{s.label}</span>
                </Link>
              </li>
            );
          })}
        </ol>
      </Card>
      {installation && (
        <p className="mt-4 px-1 text-[14.5px] text-muted-foreground">
          {installation === "arranged"
            ? <><b className="text-foreground">SchoolSpec is coming to set this up with you</b> and train your staff. You can leave these steps to us.</>
            : <>Rather have us do it? We come to the school, set everything up and train your staff.{" "}
                <Link href="/billing#installation" className="font-medium text-primary">Ask for installation →</Link></>}
        </p>
      )}
    </>
  );
}
