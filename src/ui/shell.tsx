import { registry } from "@/modules/registry";
import type { Role } from "@/modules/types";
import { AppNav, type NavEntry } from "./nav";
import { Suspense } from "react";
import { Back } from "./back";
import { Breadcrumbs } from "./breadcrumbs";
import { HowToButton, HowToPanel } from "@/help/how-to-button";
import { Finder } from "./finder";
import { FindButton } from "./find-button";
import { RouteProgress } from "./route-progress";

const CORE_NAV: { label: string; href: string; roles: Role[] }[] = [
  { label: "Home", href: "", roles: ["admin", "teacher", "student", "parent"] },
  { label: "Students", href: "/students", roles: ["admin", "teacher"] },
  { label: "Parents", href: "/guardians", roles: ["admin"] },
  { label: "Staff", href: "/staff", roles: ["admin"] },
  { label: "Archives", href: "/archives", roles: ["admin", "teacher"] },
  { label: "School settings", href: "/settings", roles: ["admin"] },
  { label: "Your SchoolSpec plan", href: "/billing", roles: ["admin"] },
];

/** App shell: the menu on the left, paper in light mode and ink in dark (nav composed from core + enabled modules — off means
 *  ABSENT), breadcrumb topbar, mobile drawer. Nothing ever moves. */
export function Shell({ schoolName, role, userName, modules, badges, logoUrl, avatarUrl, allowedTabs, children }: {
  schoolName: string; role: string; userName: string;
  modules: Set<string>; badges?: Record<string, number>;
  logoUrl?: string | null; avatarUrl?: string | null;
  /** Team & access: a limited member's granted tab keys — null/undefined = everything. */
  allowedTabs?: Set<string> | null;
  children: React.ReactNode;
}) {
  const moduleNav: NavEntry[] = [...registry.values()]
    .filter((m) => modules.has(m.key))
    .flatMap((m) => m.nav.filter((n) => n.roles.includes(role as Role)));
  const items: NavEntry[] = [
    ...CORE_NAV.filter((n) => n.roles.includes(role as Role)),
    ...moduleNav,
  ]
    .filter((n) => !allowedTabs || n.href === "" || n.href === "/archives" || allowedTabs.has(n.href.replace(/^\//, "")))
    .map((n) => ({ ...n, badge: badges?.[n.href] }));

  return (
    <div className="flex min-h-screen text-[16px] max-md:text-[18px]">
      <AppNav schoolName={schoolName} role={role} userName={userName} items={items}
        avatarUrl={avatarUrl} logoUrl={logoUrl} />
      <div className="min-w-0 flex-1">
        {/* the breadcrumb bar is desktop chrome; a phone has one ink bar. Back is the top left corner of both */}
        <header className="sticky top-0 z-30 hidden h-12 items-center justify-between gap-3 border-b border-border bg-card/85 px-4 backdrop-blur print:hidden lg:flex lg:px-8">
          <RouteProgress />
          <Suspense fallback={<span />}><Back on="paper" instead={<Breadcrumbs root={schoolName} />} /></Suspense>
          <div className="flex shrink-0 items-center gap-3">
            <FindButton />
            <HowToButton />
            {logoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logoUrl} alt="" title={schoolName}
                // a crest is square, a wordmark is wide: fixed height, width follows
                className="hidden h-10 w-auto max-w-[10rem] shrink-0 rounded-md object-contain sm:block" />
            )}
          </div>
        </header>
        <main className="relative mx-auto max-w-6xl px-4 py-4 pb-[calc(5rem+var(--sab))] max-lg:mt-[calc(3.5rem+var(--sat))] print:max-w-none print:p-0 lg:px-8 lg:py-8">{children}</main>
      </div>
      <Finder role={role} items={items} />
      <HowToPanel role={role} />
    </div>
  );
}
