"use client";
import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/** A sideways row of tabs or classes opens with the chosen one on screen, not
 *  hidden off the right edge. One watcher for every .chip-row and .tab-row in the app. */
export function KeepInView() {
  const path = usePathname(), sp = useSearchParams();
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      for (const row of document.querySelectorAll<HTMLElement>(".chip-row, .tab-row")) {
        if (row.scrollWidth <= row.clientWidth) continue;
        const on = row.querySelector<HTMLElement>("[aria-current], .border-primary, .bg-brand-container");
        if (on) row.scrollLeft += on.getBoundingClientRect().left - row.getBoundingClientRect().left - (row.clientWidth - on.offsetWidth) / 2;
      }
    });
    return () => cancelAnimationFrame(id);
  }, [path, sp]);
  return null;
}
