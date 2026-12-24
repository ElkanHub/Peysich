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
import { Notices, type Notice } from "@/ui/notices";
import { setupOf } from "@/core/setup";
import { fmtDate } from "@/lib/day";
import { getBalance, heldCount, LOW_BALANCE_PESEWAS, smsFor } from "@/messaging/wallet";
import { SMS_COST_PESEWAS } from "@/lib/sms-cost";
import { deleteAfter, getWorkingTerm, schoolWritable } from "@/core/terms";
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
  if (unacked.length) badges["/comms"] = unacked.length;

  // school logo (top bar) + the user's own avatar (sidebar) — both optional
  const userImage = (user as { image?: string | null }).image ?? null;
  const [logoUrl, avatarUrl] = await Promise.all([
    school.branding.logoUrl && r2Enabled ? presignDownload(school.branding.logoUrl) : null,
    userImage && r2Enabled ? presignDownload(userImage) : null,
  ]);

  // one line each, in a fixed order: what stops work first, reminders last
  const admin = user.role === "admin", testing = testDateOf(school);
  const setup = admin && !grants && school.status === "trial" ? await setupOf(school, modules.has("fees")) : null;
  const notices: Notice[] = [];
  if (testing) notices.push({ key: "test", tone: "warning", text: `Test date: ${fmtDate(testing, { weekday: true, year: true })}.`, ...(admin ? { href: "/settings?s=test-date", go: "Change" } : {}) });
  if (lapsed) notices.push(admin
    ? { key: "lapsed", tone: "danger", text: school.status === "expired" ? "Your free trial has ended." : "Your plan has ended.", more: `Everything is kept and readable${until ? ` until ${fmtDate(until)}` : ""}.`, href: "/billing", go: school.status === "expired" ? "Choose a plan" : "Renew" }
    : { key: "lapsed", tone: "muted", text: "The school's account is paused.", more: "You can still read everything." });
  else if (term?.state === "upcoming") notices.push({ key: "term", tone: "muted", quiet: true, away: true, also: ["attendance", "assessment", "homework"], text: `${term.name} starts ${fmtDate(term.startsAt, { weekday: true })}.`, more: "Nothing to record here until then." });
  else if (term && !term.writable) notices.push({ key: "term", tone: "muted", quiet: true, also: ["attendance", "assessment", "fees", "homework"],
    text: `${term.name} ${term.state === "closed" ? "is closed" : "has ended"}.`,
    more: admin && term.state === "ended" ? "Close it from Home." : "You can read everything; new records wait for the next term." });
  if (admin && school.status === "past_due") notices.push({ key: "pastdue", tone: "danger", text: "The payment for your plan did not go through.", more: "The school stays open for 14 days.", href: "/billing", go: "Pay now" });
  if (setup?.fresh && setup.next) notices.push({ key: "setup", tone: "brand", away: true, text: `Next step: ${setup.next.label.toLowerCase()}`, href: "/", go: `${setup.done} of ${setup.steps.length} done` });
  // a school still being set up has nobody to text yet
  if (walletLow && !(setup && setup.done < setup.steps.length)) notices.push(balance <= 0
    ? { key: "sms", tone: "danger", quiet: !held, also: ["comms", "attendance", "fees"], text: held ? `${held} SMS are waiting.` : "No SMS balance.", more: held ? "They go out after a top-up." : "Telegram and the app still work.", href: "/billing", go: "Top up" }
    : { key: "sms", tone: "warning", quiet: true, also: ["comms", "fees"], text: `${smsFor(balance, SMS_COST_PESEWAS).toLocaleString()} SMS left.`, more: "Top up soon.", href: "/billing", go: "Top up" });
  if (admin && trialDays !== null) notices.push({ key: "trial", tone: trialDays <= 3 ? "warning" : "brand", quiet: trialDays > 3, text: trialDays === 0 ? "Your free trial ends today." : `Free trial: ${trialDays} day${trialDays === 1 ? "" : "s"} left.`, href: "/billing", go: "See plans" });

  return (
    <Shell schoolName={school.name} role={user.role} userName={user.name} modules={modules}
      badges={badges} logoUrl={logoUrl} avatarUrl={avatarUrl} allowedTabs={grants?.tabs ?? null}>
      <Notices items={notices} />
      {children}
      <Flash />
      <LiveSync slug={slug} />
      <Suspense><KeepInView /></Suspense>
      <AnnouncementGate slug={slug} items={unacked} />
      <PromoGate promos={promos} />
    </Shell>
  );
}
