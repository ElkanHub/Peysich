"use client";
import { useRef, useState, useTransition } from "react";
import { Camera } from "lucide-react";
import { authClient, useSession } from "@/lib/auth-client";
import { Card, Field, Row, RowList, inputCls, btnGhostCls } from "@/ui/kit";
import { say } from "@/ui/feedback";
import { Sheet, SheetFoot, useSheet } from "@/ui/sheet";
import { useR2Upload, UploadProgress } from "@/ui/upload";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const IMAGE_LABEL = "JPG, PNG or WebP";

/** The client half of My Account: avatar, profile, password. */
export function AccountCards() {
  const { data: session } = useSession();
  const u = session?.user as { name: string; email: string; username?: string | null } | undefined;
  return (
    <>
      <AvatarCard />
      <RowList>
        <Sheet id="name" hold look="row" rowTitle="Your name" rowSub={u?.name ?? "…"} title="Your name"><NameForm name={u?.name ?? ""} /></Sheet>
        <Row title="You sign in as" sub={u?.username ?? u?.email ?? "…"} />
        <Sheet id="password" hold look="row" rowTitle="Password" rowSub="Change it" title="Change your password" sub="Other phones and computers are signed out."><PasswordForm /></Sheet>
      </RowList>
    </>
  );
}

/** A form that saves from the browser: the reason it failed on top, Save along the bottom. */
function AccountForm({ save, done, children }: { save: (f: FormData) => Promise<string | null>; done: string; children: React.ReactNode }) {
  const sheet = useSheet(), [error, setError] = useState<string | null>(null), [busy, start] = useTransition();
  return (
    <form className="flex flex-1 flex-col" onSubmit={(e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      start(async () => { const bad = await save(f); setError(bad); if (!bad) { sheet?.close(); say(done); } });
    }}>
      <div className="flex-1 space-y-4 pb-5">
        {error && <p role="alert" className="rounded-md bg-danger-soft px-3.5 py-3 text-[15px] font-medium text-danger">{error}</p>}
        {children}
      </div>
      <SheetFoot save={busy ? "Saving…" : "Save"} disabled={busy} />
    </form>
  );
}
function NameForm({ name }: { name: string }) {
  return (
    <AccountForm done="Your name is saved." save={async (f) => (await authClient.updateUser({ name: String(f.get("name")).trim() })).error?.message ?? null}>
      <Field label="Full name"><input name="name" required defaultValue={name} className={inputCls} /></Field>
    </AccountForm>
  );
}
function PasswordForm() {
  return (
    <AccountForm done="Password changed." save={async (f) => {
      const { error } = await authClient.changePassword({ currentPassword: String(f.get("current")), newPassword: String(f.get("next")), revokeOtherSessions: true });
      return error ? (error.code === "INVALID_PASSWORD" ? "That is not your password now. Try again." : error.message ?? "It could not be changed. Try again.") : null;
    }}>
      <Field label="Password now"><input name="current" type="password" autoComplete="current-password" required className={inputCls} /></Field>
      <Field label="New password, at least 8 letters or numbers"><input name="next" type="password" autoComplete="new-password" minLength={8} required className={inputCls} /></Field>
    </AccountForm>
  );
}

/** The user's OWN in-app picture — nothing to do with the photos the school
 *  collects for documents. Shows in the sidebar next to their name. */
function AvatarCard() {
  const [preview, setPreview] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const up = useR2Upload({
    kind: "photo", accept: IMAGE_TYPES, acceptLabel: IMAGE_LABEL, optimize: true,
    save: async (key) => { await authClient.updateUser({ image: key }); },
  });

  return (
    <Card>
      <h2 className="font-semibold">Profile picture</h2>
      <p className="mt-0.5 text-[13.5px] text-muted-foreground">
        Only shows inside the app. It is separate from the photo the school keeps.
      </p>
      <div className="mt-3 flex items-center gap-4">
        <span className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-soft ring-1 ring-border">
          {preview
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={preview} alt="" className="h-full w-full object-cover" />
            : <Camera size={20} className="text-primary/60" />}
          {up.busy && (
            <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-[12px] font-semibold text-white">
              {up.state.phase === "uploading" ? `${up.state.pct}%` : "…"}
            </span>
          )}
        </span>
        <div>
          <button type="button" onClick={() => inputRef.current?.click()} disabled={up.busy}
            className={btnGhostCls + " disabled:opacity-50"}>
            Choose picture
          </button>
          <p className="mt-1 text-[12px] text-muted-foreground">{IMAGE_LABEL}, up to 10 MB.</p>
          <input ref={inputRef} type="file" accept={IMAGE_TYPES.join(",")} className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              setPreview(URL.createObjectURL(f));
              up.run(f);
            }} />
        </div>
      </div>
      <UploadProgress state={up.state} onRetry={up.retry} />
      {up.state.phase === "done" && (
        <p className="mt-1 text-[13px] text-success">Saved ✓ — it appears in your sidebar on the next page load.</p>
      )}
    </Card>
  );
}
