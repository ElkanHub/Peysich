"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Clock, Loader2, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Found } from "@/app/s/[school]/find/route";
import type { NavEntry } from "./nav";

/* One box that finds anything: a page, a thing to do, a child, a parent, a
   teacher. The menu stays as it is; this is for the person who knows what they
   want and not where it lives. Pages and actions are matched here, instantly;
   people come from /find. Open it from anywhere: openFinder(), or Ctrl K. */

type Hit = { label: string; sub: string; href: string };
/** `tab` is the menu item a thing belongs to: not on your menu, not in your results. */
const DO: (Hit & { tab: string; words: string; roles: string })[] = [
  { label: "Mark today's register", sub: "Attendance", href: "/attendance", tab: "attendance", words: "attendance present absent late", roles: "admin teacher" },
  { label: "See past attendance", sub: "Record book", href: "/attendance/register", tab: "attendance", words: "register history record book print ges absent", roles: "admin teacher parent student" },
  { label: "Add a student", sub: "Students", href: "/students?open=new", tab: "students", words: "new child admit enrol pupil", roles: "admin" },
  { label: "Import students from Excel", sub: "Students", href: "/students/import", tab: "students", words: "sheet upload bulk list roster", roles: "admin" },
  { label: "Record a payment", sub: "Fees", href: "/fees", tab: "fees", words: "money cash momo bank receipt paid pay", roles: "admin" },
  { label: "Who still owes", sub: "Fees", href: "/fees?tab=ledger", tab: "fees", words: "debt owing arrears balance late", roles: "admin" },
  { label: "Change fee amounts", sub: "Fees", href: "/fees/setup", tab: "fees", words: "tuition price bill discount scholarship feeding", roles: "admin" },
  { label: "How to pay", sub: "Fees", href: "/fees", tab: "fees", words: "money momo cash bill owe receipt", roles: "parent" },
  { label: "Enter scores", sub: "Scores", href: "/assessment", tab: "assessment", words: "marks test exam sheet", roles: "teacher" },
  { label: "Which scores are missing", sub: "Scores", href: "/assessment/matrix", tab: "assessment", words: "marks sheets incomplete exam", roles: "admin" },
  { label: "Send report cards", sub: "Report cards", href: "/reports", tab: "reports", words: "results terminal publish parents", roles: "admin" },
  { label: "Design the report card", sub: "Report cards", href: "/reports?v=design", tab: "reports", words: "template layout logo", roles: "admin" },
  { label: "Write to parents", sub: "Announcements", href: "/comms?open=sms", tab: "comms", words: "sms text message blast", roles: "admin" },
  { label: "Post a notice", sub: "Announcements", href: "/comms?open=notice", tab: "comms", words: "announce announcement app news", roles: "admin teacher" },
  { label: "Set homework", sub: "Homework", href: "/homework?open=new", tab: "homework", words: "assignment give", roles: "teacher" },
  { label: "Add a teacher", sub: "Staff", href: "/staff?open=new", tab: "staff", words: "new staff login invite", roles: "admin" },
  { label: "Who teaches what", sub: "Staff", href: "/staff/allocations", tab: "staff", words: "allocation class teacher form master subject", roles: "admin" },
  { label: "Plan the term", sub: "Calendar", href: "/calendar/plan", tab: "calendar", words: "midterm break exams pta dates", roles: "admin" },
  { label: "Term dates", sub: "School settings", href: "/settings?s=calendar", tab: "settings", words: "academic year calendar start end", roles: "admin" },
  { label: "Classes", sub: "School settings", href: "/settings?s=classes", tab: "settings", words: "levels add class rename", roles: "admin" },
  { label: "Subjects", sub: "School settings", href: "/settings?s=subjects", tab: "settings", words: "curriculum add rename", roles: "admin" },
  { label: "Grades and tests", sub: "School settings", href: "/settings?s=grades", tab: "settings", words: "grading scheme weight exam class test", roles: "admin" },
  { label: "School colour, crest and motto", sub: "School settings", href: "/settings?s=identity", tab: "settings", words: "logo brand address phone", roles: "admin" },
  { label: "Signatures and stamp", sub: "School settings", href: "/settings?s=signatures", tab: "settings", words: "sign head teacher papers", roles: "admin" },
  { label: "People who help run the school", sub: "School settings", href: "/settings?s=people", tab: "settings", words: "team access cashier bursar login permission", roles: "admin" },
  { label: "School hours", sub: "School settings", href: "/settings?s=hours", tab: "settings", words: "open close time", roles: "admin" },
  { label: "Close the year", sub: "School settings", href: "/settings/promotion", tab: "settings", words: "promote move up next class graduate", roles: "admin" },
  { label: "Top up SMS", sub: "Your SchoolSpec plan", href: "/billing", tab: "billing", words: "credit balance messages buy", roles: "admin" },
  { label: "My photo, password and signature", sub: "My account", href: "/account", tab: "", words: "profile sign change", roles: "admin teacher parent student" },
  { label: "How to do things", sub: "Help", href: "/help", tab: "", words: "help guide steps tutorial stuck", roles: "admin teacher parent student" },
];

const RECENT = "schoolspec-recent";
const readRecent = (): Hit[] => { try { return (JSON.parse(localStorage.getItem(RECENT) ?? "[]") as Hit[]).slice(0, 5); } catch { return []; } };
const has = (text: string, q: string) => q.split(" ").every((w) => text.includes(w));

export const openFinder = () => window.dispatchEvent(new Event("schoolspec:find"));

export function Finder({ role, items }: { role: string; items: NavEntry[] }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); show(); } };
    window.addEventListener("schoolspec:find", show); window.addEventListener("keydown", key);
    return () => { window.removeEventListener("schoolspec:find", show); window.removeEventListener("keydown", key); };
  }, []);
  return open ? <Sheet role={role} items={items} close={() => setOpen(false)} /> : null;
}

function Sheet({ role, items, close }: { role: string; items: NavEntry[]; close: () => void }) {
  const router = useRouter();
  const box = useRef<HTMLDialogElement>(null);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const [people, setPeople] = useState<{ q: string; hits: Found[]; failed?: boolean }>({ q: "", hits: [] });
  const [recent] = useState(readRecent);
  const needle = q.trim().toLowerCase().replace(/\s+/g, " ");
  const asks = needle.length >= 2 && (role === "admin" || role === "teacher" || role === "platform_admin");

  // the browser's own dialog: it holds the focus, Esc closes it, focus goes back after
  useEffect(() => { box.current?.showModal(); }, []);
  useEffect(() => {
    if (!asks) return;
    const stop = new AbortController();
    const t = setTimeout(() => {
      fetch(`/find?q=${encodeURIComponent(needle)}`, { signal: stop.signal })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error("find"))))
        .then((hits: Found[]) => setPeople({ q: needle, hits }))
        .catch(() => { if (!stop.signal.aborted) setPeople({ q: needle, hits: [], failed: true }); });
    }, 160);
    return () => { clearTimeout(t); stop.abort(); };
  }, [needle, asks]);

  const { pages, todo } = useMemo(() => {
    const tabs = new Set(items.map((n) => n.href.replace(/^\//, "")));
    const r = role === "platform_admin" ? "admin" : role;
    const can = DO.filter((d) => d.roles.split(" ").includes(r) && tabs.has(d.tab));
    const match = (h: Hit, w = "") => has(`${h.label} ${h.sub} ${w}`.toLowerCase(), needle);
    return {
      todo: needle ? can.filter((d) => match(d, d.words)).slice(0, 5) : can.slice(0, 6),
      pages: needle ? items.map((n) => ({ label: n.label, sub: "Page", href: `/${n.href.replace(/^\//, "")}` })).filter((p) => match(p)).slice(0, 4) : [],
    };
  }, [items, role, needle]);

  const waiting = asks && people.q !== needle;
  const found = asks ? people.hits : [];
  const groups: [string, Hit[]][] = needle
    ? [["People", found], ["Pages", pages], ["Things to do", todo]]
    : [["Opened from here lately", recent], ["Things to do", todo]];
  const flat = groups.flatMap(([, h]) => h);
  const go = (h: Hit) => {
    try { localStorage.setItem(RECENT, JSON.stringify([{ label: h.label, sub: h.sub, href: h.href }, ...recent.filter((r) => r.href !== h.href)].slice(0, 5))); } catch { /* a convenience */ }
    close(); router.push(h.href);
  };
  let n = -1;
  return (
    <dialog ref={box} aria-label="Search" onClose={close} onClick={(e) => { if (e.target === box.current) close(); }}
      className="m-0 h-dvh max-h-none w-full max-w-none bg-transparent p-0 text-foreground backdrop:bg-ink/60 sm:mx-auto sm:mt-[9vh] sm:h-auto sm:max-w-xl">
      <div className="flex h-full flex-col overflow-hidden bg-card pt-[var(--sat)] shadow-[var(--shadow-lg)] sm:max-h-[74vh] sm:rounded-2xl sm:pt-0">
        <div className="flex items-center gap-2.5 border-b border-border px-4">
          {waiting ? <Loader2 size={19} className="shrink-0 animate-spin text-primary" /> : <Search size={19} className="shrink-0 text-muted-foreground" />}
          <input autoFocus type="text" value={q} aria-label="Search" enterKeyHint="go" autoComplete="off" autoCapitalize="off" spellCheck={false}
            placeholder={role === "parent" || role === "student" ? "What are you looking for?" : "A child, a parent, a page…"}
            onChange={(e) => { setQ(e.target.value); setAt(0); }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setAt((i) => Math.min(flat.length - 1, i + 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setAt((i) => Math.max(0, i - 1)); }
              if (e.key === "Enter" && flat[at]) { e.preventDefault(); go(flat[at]); }
            }}
            className="h-14 min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:text-faint" />
          <button type="button" onClick={close} className="flex h-10 shrink-0 items-center gap-1 rounded-md px-2 text-[14px] font-medium text-muted-foreground hover:bg-muted"><X size={16} /> Close</button>
        </div>
        <div className="flex-1 overflow-y-auto overscroll-contain pb-[calc(1rem+var(--sab))]">
          {groups.filter(([, h]) => h.length > 0).map(([g, hits]) => (
            <section key={g} className="pt-3.5">
              <h2 className="px-4 pb-1 text-[13px] font-medium tracking-normal text-muted-foreground">{g}</h2>
              {hits.map((h) => {
                n += 1; const i = n;
                return (
                  <button key={g + h.href + h.label} type="button" onClick={() => go(h)} onMouseMove={() => setAt(i)}
                    ref={(el) => { if (i === at && i > 5) el?.scrollIntoView({ block: "nearest" }); }}
                    className={cn("flex min-h-[54px] w-full items-center gap-3 px-4 py-2 text-left", i === at && "sm:bg-muted", "active:bg-muted")}>
                    <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[13px] font-semibold uppercase text-primary">
                      {g === "People" ? h.label.split(" ").map((w) => w[0]).slice(0, 2).join("") : g.startsWith("Opened") ? <Clock size={16} /> : <ArrowRight size={16} />}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[15.5px] font-medium leading-tight">{h.label}</span>
                      <span className="block truncate text-[13.5px] text-muted-foreground">{h.sub}</span>
                    </span>
                  </button>
                );
              })}
            </section>
          ))}
          {needle && !waiting && people.failed && people.q === needle && <p className="px-4 pt-4 text-[14px] text-danger">Names could not be searched just now. Check your connection and type again.</p>}
          {needle && !waiting && flat.length === 0 && !people.failed && (
            <p className="px-4 pt-6 text-[15px] text-muted-foreground">Nothing matches “{q.trim()}”. Try part of a name{asks ? ", an admission number" : ""} or a simpler word.</p>
          )}
        </div>
      </div>
    </dialog>
  );
}
