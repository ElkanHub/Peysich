"use client";
import { useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Loader2, School } from "lucide-react";

/** Whose numbers: the whole school, a part of it, or one class. It stays put while
 *  you move between Attendance, Scores and Money. */
export function ScopePick({ value, sections, classes }: { value: string; sections: { id: string; name: string }[]; classes: { id: string; name: string }[] }) {
  const router = useRouter(), path = usePathname(), sp = useSearchParams();
  const [pending, start] = useTransition();
  return (
    <label className="relative flex h-10 min-w-0 items-center gap-2 rounded-lg bg-card pl-3.5 shadow-[var(--shadow-sm)] max-sm:w-full">
      {pending ? <Loader2 size={15} className="shrink-0 animate-spin text-primary" /> : <School size={15} className="shrink-0 text-primary" />}
      <span className="sr-only">Whose numbers</span>
      <select value={value} onChange={(e) => {
        const p = new URLSearchParams(sp.toString());
        if (e.target.value) p.set("c", e.target.value); else p.delete("c");
        p.delete("p");
        start(() => router.push(`${path}?${p}`, { scroll: false }));
      }} className="h-10 min-w-0 flex-1 cursor-pointer bg-transparent pr-3 text-[14.5px] font-semibold outline-none">
        <option value="">Whole school</option>
        <optgroup label="Part of the school">{sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>
        <optgroup label="One class">{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
      </select>
    </label>
  );
}
