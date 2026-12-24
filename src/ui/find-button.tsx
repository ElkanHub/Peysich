"use client";
import { Search } from "lucide-react";
import { openFinder } from "./finder";

/** The desktop bar's way into the search. */
export function FindButton() {
  return (
    <button type="button" onClick={openFinder}
      className="inline-flex h-9 w-60 items-center gap-2 rounded-md border border-border bg-background px-3 text-[14px] text-muted-foreground transition-colors hover:border-border-strong">
      <Search size={15} /> Search <kbd className="ml-auto font-sans text-[12px] text-faint">Ctrl K</kbd>
    </button>
  );
}
