import Link from "next/link";
import { Lock } from "lucide-react";
import { requireSchool } from "@/core/school-context";
import { getFullAdmins, TAB_KEYS } from "@/core/access";
import { asc } from "drizzle-orm";
import { db } from "@/db";
import { plans } from "@/db/schema";
import { registry } from "@/modules/registry";
import { Card, btnCls, btnGhostCls } from "@/ui/kit";

/** Where a limited member lands when they open a tab they weren't granted.
 *  Never a dead end: it names exactly who can open the door. */
export default async function NoAccess({ params, searchParams }: {
  params: Promise<{ school: string }>;
  searchParams: Promise<{ t?: string; m?: string }>;
}) {
  const { school: slug } = await params;
  const { t, m } = await searchParams;
  const { school, user } = await requireSchool(slug);
  const mod = m ? registry.get(m) : undefined;
  if (mod) {
    // the page exists but the school's plan does not include it: say so, and where to get it
    const on = user.role === "admin" ? (await db.select().from(plans).orderBy(asc(plans.pricePerTermPesewas))).find((p) => p.key !== "trial" && p.moduleKeys.includes(mod.key)) : null;
    return (
      <div className="mx-auto max-w-md pt-6">
        <Card className="text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-soft text-primary"><Lock size={20} /></span>
          <h1 className="mt-3 text-[19px] font-semibold">{mod.nav[0]?.label ?? mod.name} is not part of {school.name}&apos;s plan</h1>
          <p className="mt-1.5 text-[15px] text-muted-foreground">{on ? <>It comes with the <b className="text-foreground">{on.name}</b> plan.</> : "Your school does not use this part of SchoolSpec. Ask the office if you think it should."}</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {on && <Link href="/billing" className={btnCls}>See the plans</Link>}
            <Link href="/" className={btnGhostCls}>Back to Home</Link>
          </div>
        </Card>
      </div>
    );
  }
  const admins = await getFullAdmins(school.id);
  const label = TAB_KEYS.find((k) => k.key === t)?.label ?? "that section";

  return (
    <div className="mx-auto max-w-md pt-10">
      <Card className="text-center">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-soft text-primary">
          <Lock size={20} />
        </span>
        <h1 className="mt-3 text-lg font-semibold">You don&apos;t have access to {label}</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Your account covers only the sections you&apos;ve been granted.
          {admins.length > 0 && (
            <> To work in {label}, ask{" "}
              <b className="text-foreground">{admins.map((a) => a.name).join(" or ")}</b>{" "}
              to grant it under School settings → People who help run the school.</>
          )}
        </p>
        <Link href="/" className="mt-4 inline-block rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-brand-strong">
          Back to Home
        </Link>
      </Card>
    </div>
  );
}
