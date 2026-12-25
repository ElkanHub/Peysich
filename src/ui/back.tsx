"use client";
import { useEffect, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { above, placeKey, type Place } from "./where";

/* Back. Always the top left corner of the bar, on a phone and on a desktop, and
 * always with the name of the place it goes to. That is the place you came from
 * (Analytics, when a child was opened from there), at the line you had scrolled
 * to; opened cold from a message, it is the page above. */

type Step = { key: string; url: string; label: string; y: number };
const KEY = "schoolspec-trail";
let trail: Step[] | null = null;
let restore: { key: string; y: number } | null = null;
const ears = new Set<() => void>();
const load = (): Step[] => { if (trail) return trail; try { trail = JSON.parse(sessionStorage.getItem(KEY) ?? "[]"); } catch { /* storage blocked */ } return (trail ??= []); };
const save = (t: Step[]) => { trail = t; try { sessionStorage.setItem(KEY, JSON.stringify(t.slice(-12))); } catch { /* storage blocked */ } ears.forEach((f) => f()); };

/** Keeps the trail, once, in the shell. */
function useTrail(path: string, q: URLSearchParams) {
  const key = placeKey(path, q), url = path + (q.size ? `?${q}` : ""), root = above(path, q) === null;
  useEffect(() => {
    const t = load(), i = t.findIndex((s) => s.key === key), clean = url.replace(/([?&])(flash|undo|art|open)=[^&]*/g, "$1").replace(/[?&]+$/, "").replace(/\?&+/, "?");
    // a place already on the trail means going back to it; a page of the menu starts afresh
    const now = { key, url: clean, label: "", y: 0 };
    save(root ? [now] : i >= 0 ? [...t.slice(0, i), { ...t[i], url: clean }] : [...t, now]);
    if (restore?.key === key) {
      // the list may still be arriving: try until it is long enough, for a second
      const { y } = restore; restore = null;
      let n = 0; const go = () => { if (document.documentElement.scrollHeight >= y + window.innerHeight || n > 10) window.scrollTo(0, y); else { n++; timer = window.setTimeout(go, 100); } };
      let timer = window.setTimeout(go, 50);
      return () => clearTimeout(timer);
    }
  }, [key, url, root]);
  useEffect(() => {
    // the name and the place on the page, at the moment someone leaves it
    const note = () => {
      const t = load(), top = t.at(-1); if (!top) return;
      top.y = window.scrollY; top.label = top.key === "/" ? "Home" : document.querySelector("main h1")?.textContent?.trim() || top.label;
    };
    document.addEventListener("click", note, true);
    return () => document.removeEventListener("click", note, true);
  }, []);
}

const FORM = /\/(new|import)$/; // a form page is not a place to go back to
export function useBack(): Place | null {
  const path = usePathname(), q = useSearchParams(), up = above(path, new URLSearchParams(q.toString())), key = placeKey(path, new URLSearchParams(q.toString()));
  const from = useSyncExternalStore((f) => { ears.add(f); return () => { ears.delete(f); }; }, () => {
    const t = load(), i = t.findIndex((s) => s.key === key), last = (i < 0 ? t : t.slice(0, i)).filter((s) => !FORM.test(s.key)).at(-1);
    return last?.label ? JSON.stringify([last.url, last.label]) : null;
  }, () => null);
  if (!up) return null;
  if (!from) return up;
  const [href, label] = JSON.parse(from) as [string, string];
  return { href, label };
}

/** `ink` is the phone's bar, `paper` the desktop's. `instead` shows on pages with nothing above them. */
export function Back({ on, instead, keep }: { on: "ink" | "paper"; instead: React.ReactNode; /** one of the two bars keeps the trail */ keep?: boolean }) {
  const to = useBack();
  return (
    <>
      {keep && <Keeper />}
      {to ? (
        <Link href={to.href} data-back="" onClick={() => {
          const key = placeKey(...((u) => [u.pathname, u.searchParams] as const)(new URL(to.href, window.location.href)));
          const s = load().find((x) => x.key === key); if (s) restore = { key, y: s.y };
        }} className={cn("-ml-2.5 flex h-11 min-w-0 flex-1 items-center gap-0.5 rounded-md pr-3 text-[15.5px] font-semibold",
          on === "ink" ? "text-ink-text-strong hover:bg-ink-2" : "max-w-fit text-[14.5px] text-primary hover:bg-muted")}>
          <ChevronLeft size={24} className="shrink-0" aria-hidden /><span className="sr-only">Back to </span><span className="truncate">{to.label}</span>
        </Link>
      ) : instead}
    </>
  );
}
function Keeper() { const p = usePathname(), q = useSearchParams(); useTrail(p, new URLSearchParams(q.toString())); return null; }
