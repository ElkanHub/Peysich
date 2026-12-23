import { Suspense } from "react";
import { KeepInView } from "@/ui/keep-in-view";
import { testDateOf } from "@/core/clock";
import { requireSchool } from "@/core/school-context";
import { getNavBadges } from "@/core/badges";
import { getUnackedAnnouncements } from "@/modules/comms/unacked";
import { r2Enabled, presignDownload } from "@/lib/r2";
import { Flash } from "@/ui/feedback";
import { LiveSync } from "@/ui/live-sync";
import { AnnouncementGate } from "@/ui/announcement-gate";
import { PromoGate } from "@/ui/promo-gate";
import { activePromos } from "@/app/platform/actions";
import { Shell } from "@/ui/shell";
import { Banner } from "@/ui/kit";
import { getBalance, heldCount, LOW_BALANCE_PESEWAS, smsFor } from "@/messaging/wallet";
import { SMS_COST_PESEWAS } from "@/lib/sms-cost";
import { deleteAfter, fmtDay, getWorkingTerm, schoolWritable } from "@/core/terms";
import type { Metadata } from "next";

/** A school's pages are private. Belt and braces with the proxy's
 *  X-Robots-Tag on every subdomain response. */
export const metadata: Metadata = { robots: { index: false, follow: false, nocache: true } };

/** A suspended Neon compute can take ~10s to wake; the platform's default
 *  function window kills the first request after a quiet spell mid-flight
 *  ("error → try again → works"). Give every school page and its server
 *  actions room to ride the wake-up out. */
export const maxDuration = 60;

const daysUntil = (d: Date) => Math.max(0, Math.ceil((+d - Date.now()) / 86400000));

export default async function SchoolLayout({ children, params }: {
  children: React.ReactNode; params: Promise<{ school: string }>;
}) {
  const { school: slug } = await params;
  const { school, user, modules, grants } = await requireSchool(slug);


  const trialDays = school.status === "trial" && school.trialEndsAt
    ? daysUntil(school.trialEndsAt) : null;
  const lapsed = !schoolWritable(school.status);
  const [badges, unacked, balance, term, until, promos] = await Promise.all([
    getNavBadges(school.id, user.role, user.id),
    getUnackedAnnouncements(school.id, user.id, user.role),
    user.role === "admin" ? getBalance(school.id) : null,
    getWorkingTerm(school.id), lapsed ? deleteAfter(school) : null, activePromos(school.id, user.role).catch(() => []),
  ]);
  const walletLow = balance !== null && !testDateOf(school) && balance < LOW_BALANCE_PESEWAS;
  const held = walletLow && balance !== null && balance <= 0 ? await heldCount(school.id) : 0;
  // frozen: the subscription lapsed, or no term can take writes. Everything
  // stays readable; the server refuses writes; one card says what to do.
  const frozen = lapsed || (term !== null && !term.writable);
  if (unacked.length) badges["/comms"] = unacked.length;

  // school logo (top bar) + the user's own avatar (sidebar) — both optional
  const userImage = (user as { image?: string | null }).image ?? null;
  const [logoUrl, avatarUrl] = await Promise.all([
    school.branding.logoUrl && r2Enabled ? presignDownload(school.branding.logoUrl) : null,
    userImage && r2Enabled ? presignDownload(userImage) : null,
  ]);

  return (
    <Shell schoolName={school.name} role={user.role} userName={user.name} modules={modules}
      badges={badges} logoUrl={logoUrl} avatarUrl={avatarUrl} allowedTabs={grants?.tabs ?? null}>
      {testDateOf(school) && (
        <Banner tone="warning" action={user.role === "admin" ? { href: "/settings#test-date", label: "Change" } : undefined}>
          <b>Test date: {new Date(testDateOf(school) + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "long", year: "numeric" })}.</b> The app behaves as if it were this day. No SMS, email or Telegram leaves it.
        </Banner>
      )}
      {/* page-level notices, one Banner each, in a fixed order: trial → payment → frozen → wallet */}
      {trialDays !== null && user.role === "admin" && (
        <Banner tone="brand" action={{ href: "/billing", label: "Choose a plan" }}>
          {trialDays <= 1
            ? <><b>Your free trial ends {trialDays === 1 ? "tomorrow" : "today"}.</b> Choose a plan to keep going — nothing is deleted either way.</>
            : <><b>Free trial</b> — {trialDays} days left. Your data stays safe either way.</>}
        </Banner>
      )}
      {school.status === "past_due" && user.role === "admin" && (
        <Banner tone="danger" action={{ href: "/billing", label: "Pay now" }}>
          <b>The payment for your plan did not go through.</b> The school stays open for 14 days. Your data is safe.
        </Banner>
      )}
      {frozen && (
        <Banner tone="muted" action={user.role === "admin" && lapsed ? { href: "/billing", label: "Renew" } : undefined}>
          {lapsed
            ? user.role === "admin"
              ? <><b>{school.status === "expired" ? "Your free trial has ended." : "Your subscription has ended."}</b> Everything is kept and readable{until ? ` until ${fmtDay(until)}` : ""}. {school.status === "expired" ? "Choose a plan to carry on." : "Renew to open the next term."}</>
              : <><b>The school&apos;s account is paused.</b> Records are kept and readable.</>
            : term?.state === "closed"
              ? <><b>{term.name} is closed.</b> {user.role === "admin" ? "The next term opens by itself on its first day." : "Records stay readable until the next term opens."}</>
              : <><b>{term?.name} has ended.</b> {user.role === "admin" ? "Close it from Home, then open the next term." : "Records stay readable until the next term opens."}</>}
        </Banner>
      )}
      {walletLow && (
        <Banner tone={balance <= 0 ? "danger" : "warning"} action={{ href: "/billing", label: "Top up" }}>
          {balance <= 0
            ? <><b>No SMS balance.</b>{held ? ` ${held} SMS are waiting and send by themselves after a top-up.` : " SMS to parents and teachers have stopped."} Telegram and the app still get every message.</>
            : <><b>SMS is running low</b> — {smsFor(balance, SMS_COST_PESEWAS).toLocaleString()} SMS left. Top up so absence alerts and bills keep going out.</>}
        </Banner>
      )}
      {children}
      <Flash />
      <LiveSync slug={slug} />
      <Suspense><KeepInView /></Suspense>
      <AnnouncementGate slug={slug} items={unacked} />
      <PromoGate promos={promos} />
    </Shell>
  );
}
