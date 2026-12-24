"use client";
import { useState, useTransition } from "react";
import { issueLogin, resetLogin, type IssueResult } from "@/app/s/[school]/accounts-actions";

/** "Create login" button: shows the generated credentials ONCE, inline. */
export function IssueLoginButton({ slug, kind, id }: {
  slug: string; kind: "staff" | "guardian" | "student"; id: string;
}) {
  const [res, setRes] = useState<IssueResult | null>(null);
  const [pending, start] = useTransition();
  if (res && "loginAs" in res)
    return (
      <span className="selectable block rounded-md bg-success-soft px-3 py-2 font-mono text-[14px] text-success">
        {res.loginAs} / {res.password}
      </span>
    );
  return (
    <span>
      <button disabled={pending}
        onClick={() => start(async () => setRes(await issueLogin(slug, kind, id)))}
        className="inline-flex min-h-10 shrink-0 items-center rounded-md border border-border bg-card px-3 text-[14px] font-medium hover:bg-muted disabled:opacity-50">
        {pending ? "Working…" : "Create login"}
      </button>
      {res && "error" in res && <span className="mt-1 block text-[13.5px] text-danger">{res.error}</span>}
    </span>
  );
}

/** "Reset password" for an existing login — the office recovery flow when a
 *  student/teacher/parent misplaces their credentials. Shown once. */
export function ResetPasswordButton({ slug, kind, id }: {
  slug: string; kind: "staff" | "guardian" | "student"; id: string;
}) {
  const [res, setRes] = useState<IssueResult | null>(null);
  const [pending, start] = useTransition();
  if (res && "loginAs" in res)
    return (
      <span className="selectable block rounded-md bg-success-soft px-3 py-2 font-mono text-[14px] text-success">
        {res.loginAs} / {res.password}
      </span>
    );
  return (
    <span>
      <button disabled={pending}
        onClick={() => start(async () => setRes(await resetLogin(slug, kind, id)))}
        className="inline-flex min-h-10 shrink-0 items-center rounded-md border border-border bg-card px-3 text-[14px] font-medium hover:bg-muted disabled:opacity-50">
        {pending ? "Working…" : "Reset password"}
      </button>
      {res && "error" in res && <span className="mt-1 block text-[13.5px] text-danger">{res.error}</span>}
    </span>
  );
}
