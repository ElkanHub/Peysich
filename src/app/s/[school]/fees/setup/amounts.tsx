"use client";
import { useState } from "react";
import { Field, btnCls, btnGhostCls, inputCls } from "@/ui/kit";
import { SubmitButton } from "@/ui/feedback";

/** What every level pays for one fee: type them all, save once. */
export function Amounts({ save, fee, rows }: {
  save: (f: FormData) => Promise<void>; fee: string; rows: { id: string; name: string; ghs: string }[];
}) {
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(rows.map((r) => [r.id, r.ghs])));
  const [all, setAll] = useState("");
  const changed = rows.filter((r) => (Number(v[r.id]) || 0) !== (Number(r.ghs) || 0)).length;
  return (
    <form action={save}>
      <div className="mb-4 flex items-end gap-2 rounded-md bg-muted/60 p-3">
        <div className="min-w-0 flex-1 sm:max-w-52"><Field label="Same for everyone? (GHS)">
          <input inputMode="decimal" value={all} onChange={(e) => setAll(e.target.value.replace(/[^\d.]/g, ""))} placeholder="450" className={inputCls} />
        </Field></div>
        <button type="button" disabled={!all} onClick={() => { setV(Object.fromEntries(rows.map((r) => [r.id, all]))); setAll(""); }} className={btnGhostCls + " disabled:opacity-50"}>Fill in all</button>
      </div>
      <ul className="divide-y divide-border">
        {rows.map((r) => (
          <li key={r.id}>
            <label className="flex min-h-14 items-center justify-between gap-3">
              <span className="text-[15.5px] font-medium">{r.name}</span>
              <span className="flex items-center gap-2 text-[14px] text-muted-foreground">GHS
                <input name={`a_${r.id}`} inputMode="decimal" value={v[r.id] ?? ""} onChange={(e) => setV({ ...v, [r.id]: e.target.value.replace(/[^\d.]/g, "") })}
                  onFocus={(e) => e.currentTarget.select()} placeholder="nothing" data-nums="" className={inputCls + " !w-28 text-right"} />
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="sticky bottom-[calc(3.6rem+var(--sab))] z-10 -mx-4 mt-3 border-t border-border bg-card px-4 py-3 lg:static lg:mx-0 lg:border-0 lg:px-0">
        <SubmitButton className={btnCls + " w-full sm:w-auto"} pendingText="Saving…">Save {fee.toLowerCase()}{changed ? ` for ${changed} level${changed === 1 ? "" : "s"}` : ""}</SubmitButton>
      </div>
    </form>
  );
}
