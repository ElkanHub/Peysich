import { Suspense, type ReactNode } from "react";
import { PanelGuard } from "./panel-guard";
import { Skeleton } from "./kit";
import { cn } from "@/lib/utils";

/** One section of a screen that gathers from many places. It loads by itself
 *  (the rest of the page never waits for it), holds its height while it does so
 *  nothing jumps, and if it fails it says so in its own space and offers to try
 *  again. `what` names it in plain words: "the fees". */
export function Panel({ what, rows = 3, className, children }: {
  what: string; /** how tall the waiting shape is, in lines */ rows?: number; className?: string; children: ReactNode;
}) {
  return (
    <PanelGuard what={what} className={className}>
      <Suspense fallback={<PanelSkeleton rows={rows} className={className} />}>{children}</Suspense>
    </PanelGuard>
  );
}

export function PanelSkeleton({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div aria-busy="true" className={cn("rounded-lg bg-card p-5 shadow-[var(--shadow-md)]", className)}>
      <Skeleton className="h-4 w-36" />
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="mt-4 flex items-center gap-4">
          <Skeleton className="h-3.5 w-28" /><Skeleton className="h-2.5 flex-1" /><Skeleton className="h-3.5 w-12" />
        </div>
      ))}
    </div>
  );
}
