"use client";
import { Component, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { unstable_rethrow } from "next/navigation";
import { cn } from "@/lib/utils";

type P = { what: string; className?: string; children: ReactNode };

/** Keeps one section's failure inside that section. */
class Guard extends Component<P & { retry: () => void; busy: boolean }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError(e: unknown) { unstable_rethrow(e); return { failed: true }; } // redirects and 404s still travel
  // Try again asks the server for the page once more; when the new section arrives, show it
  componentDidUpdate(prev: P) { if (this.state.failed && prev.children !== this.props.children) this.setState({ failed: false }); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className={cn("flex items-center justify-between gap-3 rounded-lg bg-card px-5 py-4 text-[14px] shadow-[var(--shadow-md)]", this.props.className)}>
        <span className="text-muted-foreground">Could not load {this.props.what}. The rest of the page is fine.</span>
        <button type="button" className="shrink-0 font-semibold text-primary" disabled={this.props.busy} onClick={this.props.retry}>{this.props.busy ? "Trying…" : "Try again"}</button>
      </div>
    );
  }
}
export function PanelGuard(p: P) {
  const router = useRouter();
  const [busy, start] = useTransition();
  return <Guard {...p} busy={busy} retry={() => start(() => router.refresh())} />;
}
