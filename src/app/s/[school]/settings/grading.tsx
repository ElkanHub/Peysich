"use client";
import { useState, useTransition } from "react";
import { saveGradingScheme } from "../actions-grading";
import { btnGhostCls, inputCls } from "@/ui/kit";
import { say } from "@/ui/feedback";
import { SheetFoot, useSheet } from "@/ui/sheet";

type Band = { min: number; grade: string; remark: string };

/** Grading scheme editor: CA/exam weights + editable grade bands. */
export function GradingEditor({ slug, caWeight, bands }: {
  slug: string; caWeight: number; bands: Band[];
}) {
  const [ca, setCa] = useState(caWeight);
  const [rows, setRows] = useState<Band[]>(bands);
  const [error, setError] = useState("");
  const [pending, start] = useTransition(), sheet = useSheet();
  const set = (i: number, k: keyof Band, v: string) =>
    setRows(rows.map((r, j) => (j === i ? { ...r, [k]: k === "min" ? Number(v) : v } : r)));

  return (
    <form className="flex flex-1 flex-col" onSubmit={(e) => {
      e.preventDefault();
      start(async () => { const r = await saveGradingScheme(slug, ca, rows); if (r && "error" in r) setError(r.error!); else { sheet?.close(); say("Grades saved."); } });
    }}>
      <div className="flex-1 pb-5">
      {error && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3.5 py-3 text-[15px] font-medium text-danger">{error}</p>}
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[15px]">
        <label htmlFor="ca">Class tests count for</label>
        <input id="ca" type="number" min={0} max={100} value={ca}
          onChange={(e) => setCa(Number(e.target.value))} className={inputCls + " !w-20"} />
        <span>%</span>
        <span className="text-muted-foreground">and the exam for {100 - ca}%.</span>
      </div>
      <div className="overflow-x-auto"><table className="mt-3 w-full text-sm">
        <thead><tr className="text-left text-xs text-muted-foreground">
          <th className="py-1">From</th><th>Grade</th><th>Remark</th><th /></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td className="py-1 pr-2"><input type="number" aria-label="From score" value={r.min} onChange={(e) => set(i, "min", e.target.value)} className={inputCls + " !w-16"} /></td>
              <td className="pr-2"><input value={r.grade} onChange={(e) => set(i, "grade", e.target.value)} className={inputCls + " !w-14"} /></td>
              <td className="pr-2"><input value={r.remark} onChange={(e) => set(i, "remark", e.target.value)} className={inputCls} /></td>
              <td><button type="button" onClick={() => setRows(rows.filter((_, j) => j !== i))}
                aria-label={`Remove grade ${r.grade}`} className="flex h-10 w-9 items-center justify-center text-[18px] text-muted-foreground hover:text-danger">×</button></td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <button type="button" onClick={() => setRows([...rows, { min: 0, grade: "", remark: "" }])} className={btnGhostCls + " mt-3"}>Add a grade</button>
      </div>
      <SheetFoot save={pending ? "Saving…" : "Save grades"} disabled={pending} />
    </form>
  );
}
