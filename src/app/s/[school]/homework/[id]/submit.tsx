"use client";
import { useRef, useState, useTransition } from "react";
import { submitHomework } from "../../portal-actions";
import { Card, btnCls, btnGhostCls, inputCls } from "@/ui/kit";
import { say } from "@/ui/feedback";
import { Sheet, SheetFoot, useSheet } from "@/ui/sheet";

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

type Props = { slug: string; assignmentId: string; uploadsEnabled: boolean; existingNote: string; hasFile: boolean; submittedAt: string | null };

/** Student hand-in: a photo (camera or gallery) and/or a typed answer, straight
 *  to R2. Hand in stays grey until there is something to hand in. */
export function SubmitHomework(p: Props) {
  const [handedAt, setHandedAt] = useState<string | null>(p.submittedAt);
  return (
    <Card className="text-center">
      {handedAt && <p className="mb-3 text-[20px] font-bold text-success">Handed in at {hhmm(handedAt)}</p>}
      <Sheet id="hand-in" hold look={handedAt ? "ghost" : "primary"} label={handedAt ? "Change what I handed in" : "Hand in my work"} title={handedAt ? "Change what I handed in" : "Hand in my work"}>
        <HandIn {...p} done={(at) => { setHandedAt(at); say("Handed in. Well done."); }} />
      </Sheet>
    </Card>
  );
}

function HandIn({ slug, assignmentId, uploadsEnabled, existingNote, hasFile, done }: Props & { done: (at: string | null) => void }) {
  const sheet = useSheet();
  const [note, setNote] = useState(existingNote);
  const [fileKey, setFileKey] = useState("");
  const [upload, setUpload] = useState<"" | "busy" | "done" | "failed">("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);

  async function pickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUpload("busy"); setError("");
    try {
      const res = await fetch("/api/upload", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "submission", contentType: file.type || "application/octet-stream", size: file.size }),
      });
      if (!res.ok) throw new Error();
      const { url, key } = await res.json();
      const put = await fetch(url, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
      if (!put.ok) throw new Error();
      setFileKey(key); setUpload("done");
    } catch { setUpload("failed"); }
  }

  const canHandIn = upload !== "busy" && (upload === "done" || note.trim() !== "" || hasFile);

  return (
      <form className="flex flex-1 flex-col" action={(f) => start(async () => {
        f.set("fileKey", fileKey);
        const r = await submitHomework(slug, assignmentId, f);
        if (r && "ok" in r) { sheet?.close(); done(r.submittedAt ?? null); }
        else setError((r as { error?: string })?.error ?? "That did not go through. Please try again.");
      })}>
        <div className="flex-1 pb-5">
        {error && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3.5 py-3 text-[15px] font-medium text-danger">{error}</p>}
        {uploadsEnabled ? (
          <div className="mb-3">
            <p className="mb-1.5 text-[14px] font-medium text-foreground/80">Your work</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => camera.current?.click()} disabled={upload === "busy"} className={btnCls}>
                Take a photo of your work
              </button>
              <button type="button" onClick={() => gallery.current?.click()} disabled={upload === "busy"} className={btnGhostCls}>
                Choose a file
              </button>
            </div>
            <input ref={camera} type="file" accept="image/*" capture="environment" onChange={pickFile} className="hidden" />
            <input ref={gallery} type="file" accept="image/*,.pdf" onChange={pickFile} className="hidden" />
            <p className={`mt-2 text-sm ${upload === "done" ? "font-medium text-success" : upload === "failed" ? "text-danger" : "text-muted-foreground"}`}>
              {upload === "busy" ? "Uploading…" : upload === "done" ? "Photo attached ✓"
                : upload === "failed" ? "The upload did not finish. Try again." : hasFile ? "Your earlier photo is still attached" : ""}
            </p>
          </div>
        ) : (
          <p className="mb-3 text-[14.5px] text-muted-foreground">Photos are not switched on at your school yet. Type your answer below.</p>
        )}
        <label className="mb-1 block text-[14px] font-medium text-foreground/80">Or type your answer</label>
        <textarea name="note" value={note} onChange={(e) => setNote(e.target.value)} rows={7} className={inputCls} />
        </div>
        <SheetFoot save={pending ? "Handing in…" : "Hand in"} disabled={pending || !canHandIn} />
      </form>
  );
}
