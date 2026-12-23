"use client";
import Link, { useLinkStatus } from "next/link";
import type { ComponentProps } from "react";

/** A link that changes part of the page you are on (a week, a class, a tab):
 *  it keeps your place, and dims under the finger until the answer is here. */
export function SoftLink({ children, ...p }: ComponentProps<typeof Link>) {
  return <Link scroll={false} {...p}>{children}<Pending /></Link>;
}
function Pending() {
  const { pending } = useLinkStatus();
  return pending ? <i data-pending="" hidden /> : null; // globals.css dims the link that holds it
}
