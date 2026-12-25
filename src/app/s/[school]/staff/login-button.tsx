"use client";
import { useState, useTransition } from "react";
import { issueStaffLogin } from "./staff-actions";

/** "Create login" on the Staff File. Goes through staff-actions so a bursar
 *  gets the LIMITED bursar grant, never a full admin. Credentials show once. */
export function StaffLoginButton({ slug, id }: { slug: string; id: string }) {
  const [res, setRes] = useState<Awaited<ReturnType<typeof issueStaffLogin>> | null>(null);
  const [pending, start] = useTransition();
  if (res && "loginAs" in res)
    return (
      <span className="selectable rounded-md bg-success-soft px-3 py-2 font-mono text-[14px] text-success">
        {res.loginAs} / {res.password}
      </span>
    );
  return (
    <span>
      <button disabled={pending}
        onClick={() => start(async () => setRes(await issueStaffLogin(slug, id)))}
        className="inline-flex min-h-10 items-center rounded-md border border-border bg-card px-3 text-[14px] font-medium hover:bg-muted disabled:opacity-50">
        {pending ? "…" : "Create login"}
      </button>
      {res && "error" in res && <span className="ml-1 text-xs text-danger">{res.error}</span>}
    </span>
  );
}
