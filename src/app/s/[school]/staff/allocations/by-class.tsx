"use client";
import { useState, useTransition } from "react";
import { Check, Loader2 } from "lucide-react";
import { Fold } from "@/ui/person";
import { inputCls } from "@/ui/kit";
import { cn } from "@/lib/utils";

export type ClassRow = {
  id: string; name: string; hint: string; /** nobody yet for some of it */ gaps: number;
  slots: { key: string; label: string; teacherId: string; save: (teacherId: string) => Promise<unknown> }[];
};

/** Who teaches what, a class at a time: open the class, choose a name. Each
 *  choice saves itself. The drag-and-drop grid is for a big screen. */
export function ByClass({ rows, teachers }: { rows: ClassRow[]; teachers: { id: string; name: string }[] }) {
  return (
    <div className="rounded-lg bg-card px-4 shadow-[var(--shadow-sm)]">
      {rows.map((c) => (
        <Fold key={c.id} title={c.name} hint={<span className={c.gaps ? "text-warning" : undefined}>{c.gaps ? `${c.gaps} without a teacher` : c.hint}</span>}>
          <ul className="space-y-3">{c.slots.map((s) => <Pick key={s.key} slot={s} teachers={teachers} />)}</ul>
        </Fold>
      ))}
    </div>
  );
}

function Pick({ slot, teachers }: { slot: ClassRow["slots"][number]; teachers: { id: string; name: string }[] }) {
  const [value, setValue] = useState(slot.teacherId);
  const [state, setState] = useState<"" | "saved" | "failed">("");
  const [busy, start] = useTransition();
  return (
    <li>
      <label className="block">
        <span className="mb-1 flex items-center justify-between text-[14px] font-medium">{slot.label}
          <span aria-live="polite" className="flex items-center gap-1 text-[13px]">
            {busy ? <Loader2 size={13} className="animate-spin text-muted-foreground" /> : state === "saved" ? <span className="flex items-center gap-1 text-success"><Check size={14} /> Saved</span> : state === "failed" ? <span className="text-danger">Not saved. Try again</span> : null}
          </span>
        </span>
        <select value={value} disabled={busy} className={cn(inputCls, !value && "border-warning/60")}
          onChange={(e) => {
            const v = e.target.value, before = value;
            setValue(v); setState("");
            start(async () => { try { await slot.save(v); setState("saved"); } catch { setValue(before); setState("failed"); } });
          }}>
          <option value="">Nobody yet</option>
          {teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>
    </li>
  );
}
