"use client";
import { useState, useSyncExternalStore, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { placeEntry, clearEntry, setEntryTeacher } from "./actions";
import { Field, inputCls } from "@/ui/kit";
import { SheetBody, SheetForm, SheetRemove } from "@/ui/sheet";

/* Tap a period and the side panel opens with the subjects: one tap places (or
 * replaces) the lesson and the panel moves on to the next empty period, so a week
 * is filled by tapping subjects one after another. */

export type SlotSubject = { id: string; name: string; teacher: string | null };
export type SlotEntry = {
  id: string; subjectId: string; chosen: boolean;
  teacherName: string | null;
  pool: { id: string; name: string; role: string }[];
};

/* ponytail: one open panel per page, shared through a module-level store so
 * a cell can hand the panel on to the next empty cell without lifting state
 * through the server-rendered grid. */
let openSlot: string | null = null, handedOn = false;
const listeners = new Set<() => void>();
const setOpenSlot = (k: string | null, on = false) => { openSlot = k; handedOn = on; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const getOpen = () => openSlot;
const getServerOpen = () => null;

/** Opens a period's panel from the phone's list; the panel itself belongs to the
 *  week's grid, which is on the page but out of sight there. */
export function SlotOpener({ slot, label }: { slot: string; label: string }) {
  return <button type="button" onClick={() => setOpenSlot(slot)} className="min-h-10 shrink-0 rounded-md border border-border px-3 text-[14px] font-medium hover:bg-muted">{label}</button>;
}

export function SlotEditor({ slug, classId, day, slotId, base, label, entry, subjects, nextEmpty, when }: {
  slug: string; classId: string; day: string; slotId: string; base: string;
  /** abbreviated subject label for the cell, or null when the period is free */
  label: string | null;
  entry: SlotEntry | null;
  subjects: SlotSubject[];
  /** "day:slotId" of the next free period after this one, if any */
  nextEmpty: string | null;
  /** the day and time in words, for the phone's sheet */
  when: string;
}) {
  const key = `${day}:${slotId}`;
  const open = useSyncExternalStore(subscribe, getOpen, getServerOpen) === key;
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();

  const phone = typeof window !== "undefined" && window.innerWidth < 768;
  const place = (subjectId: string) => start(async () => {
    const r = await placeEntry(slug, classId, day, slotId, subjectId);
    if ("error" in r) { setError(r.error); return; }
    setError(null); router.refresh();
    // a phone's list shows one day: do not carry the panel into another
    setOpenSlot(phone && nextEmpty?.split(":")[0] !== day ? null : nextEmpty, true);
  });

  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpenSlot(key)} data-slot={key}
        title={entry ? `${subjects.find((s) => s.id === entry.subjectId)?.name ?? ""}${entry.teacherName ? ` — ${entry.teacherName}` : ""}` : "Add a lesson"}
        className="flex min-h-11 w-full items-center justify-center px-1 py-2 text-center hover:bg-primary/10">
        {label
          ? <span className="font-medium">{label}</span>
          : <span className="text-[12px] text-faint">Add</span>}
      </button>
      {open && createPortal(
        <SheetBody id={`slot-${key}`} still={handedOn} title={entry ? "Change this lesson" : "Which subject?"} sub={when} done={() => { if (openSlot === key) setOpenSlot(null); }}>
          {error && <p role="alert" className="rounded-md bg-danger-soft px-3.5 py-3 text-[15px] font-medium text-danger">{error}</p>}
          {entry?.teacherName && <p className="text-[15px]">Taught by <b>{entry.teacherName}</b>{entry.chosen && ", chosen for this period"}</p>}
          <div className="divide-y divide-border rounded-lg border border-border" aria-busy={pending}>
            {subjects.map((s) => (
              <button key={s.id} type="button" disabled={pending} onClick={() => place(s.id)} aria-pressed={entry?.subjectId === s.id}
                className={`flex min-h-12 w-full items-center justify-between gap-3 px-3.5 py-2 text-left text-[15.5px] font-medium first:rounded-t-lg last:rounded-b-lg hover:bg-muted disabled:opacity-60 ${entry?.subjectId === s.id ? "bg-brand-soft text-primary" : ""}`}>
                <span className="min-w-0 truncate">{s.name}</span>
                <span className="shrink-0 text-[13.5px] font-normal text-muted-foreground">{s.teacher ?? "No teacher yet"}</span>
              </button>
            ))}
          </div>
          {entry && <SheetRemove action={clearEntry.bind(null, slug, entry.id)} label="Remove this lesson" title="Remove this lesson?" body="The period becomes free.">
            <input type="hidden" name="back" value={base} />
          </SheetRemove>}
          {entry && entry.pool.length > 1 && (
            <SheetForm action={setEntryTeacher.bind(null, slug, entry.id)} save="Save teacher">
              <input type="hidden" name="back" value={base} />
              <Field label="Who takes it in this period?">
                <select name="teacherId" defaultValue={entry.chosen ? undefined : ""} className={inputCls}>
                  <option value="">The usual teacher</option>
                  {entry.pool.map((p) => <option key={p.id} value={p.id}>{p.name}{p.role === "assistant" ? " (assistant)" : ""}</option>)}
                </select>
              </Field>
            </SheetForm>
          )}
        </SheetBody>, document.body)}
    </>
  );
}
