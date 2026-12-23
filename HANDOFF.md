# HANDOFF — Owner Setup Checklist

> **Connecting the real domain, email, SMS and push?** The step-by-step guide with the exact
> DNS records is **[docs/CONNECTIONS.md](docs/CONNECTIONS.md)**. This file is the broader checklist.

Everything only you can do. Each item says where to do it and which env var it fills
(set env vars in Vercel → Project → Settings → Environment Variables).
**The app runs fully locally with none of these** (`npm run dev` + local Postgres).

Status: 🚧 maintained during the build; finalized at deployment. Items marked *later*
aren't needed until the phase shown.

## 0. Deploy WITHOUT a domain first (preview mode — works today)
No domain needed to see it live. On `yourapp.vercel.app` the app runs in **preview mode**:
schools are entered via a link instead of a subdomain (auth still verifies membership —
same security, different URL shape).
- [ ] Vercel: import the repo, set `DATABASE_URL`, `BETTER_AUTH_SECRET`, and:
      `NEXT_PUBLIC_ROOT_DOMAIN=yourapp.vercel.app`, `BETTER_AUTH_URL=https://yourapp.vercel.app`.
- [ ] Migrate + seed Neon (section 2), then:
      - Marketing/signup: `https://yourapp.vercel.app`
      - A school: visit `https://yourapp.vercel.app/t/<school-slug>` once, then sign in
        (`/t/exit` returns to the marketing site)
      - Platform console: `https://yourapp.vercel.app/platform`
When you later complete section 1 (real domain + wildcard) and update the two env vars +
redeploy, subdomain mode takes over automatically — no code changes.

## 1. Domain & DNS (when you buy the domain)
- [ ] Buy the domain (`schoolspec.com` (done)).
- [ ] In Vercel: add the project, then add domains `schoolspec.com`, `www.schoolspec.com`, `admin.schoolspec.com` and `*.schoolspec.com` — then move the nameservers to Vercel (docs/CONNECTIONS.md §1).
- [ ] Point the domain's **nameservers to Vercel** (required for wildcard TLS). Vercel shows the
      two NS values when you add the domain.
- [ ] Set `NEXT_PUBLIC_ROOT_DOMAIN=schoolspec.com`.

## 2. Database — Neon (Phase 0 deploy)
- [ ] Create a Neon project (region: closest available to Ghana, e.g. AWS eu-west).
- [ ] Copy the pooled connection string → `DATABASE_URL`.

## 3. Auth (Phase 0 deploy)
- [ ] Generate a secret: `openssl rand -base64 32` → `BETTER_AUTH_SECRET`.
- [ ] Set `BETTER_AUTH_URL=https://schoolspec.com`.
- [ ] **Turnstile** (robot check on sign-in / sign-up): Cloudflare dashboard → Turnstile →
      Add widget, hostnames `schoolspec.com` + `localhost` → `NEXT_PUBLIC_TURNSTILE_SITE_KEY`,
      `TURNSTILE_SECRET_KEY` (docs/CONNECTIONS.md §2). Email + password is the only sign-in.

## 4. File storage — Cloudflare R2 (Phase 1)
- [ ] Cloudflare account → R2 → create bucket `peysich` → API token (Object Read & Write)
      → `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`.
- Until these are set, every upload UI (photos, documents, logo) shows
  "activates once file storage is configured" instead of dead controls.
- Optional `R2_ENDPOINT` overrides the account URL for any S3-compatible
  store (e.g. MinIO for local dev); leave it unset in production.
- R2 bucket → Settings → CORS policy: allow `PUT` and `GET` from your app
  origins (`https://schoolspec.com`, `https://*.schoolspec.com`, and your
  `*.vercel.app` URL while in preview mode) — browsers upload straight to R2
  with presigned URLs, so R2 must accept cross-origin PUTs.

## 5. Payments — Paystack (*later*, Phase 3)
- [ ] Register/verify a Paystack business account (needs business KYC docs).
- [ ] Copy live keys → `PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY`.
- [ ] Set webhook URL in Paystack dashboard: `https://schoolspec.com/api/webhooks/paystack`.

## 6. Email — Resend (*later*, Phase 1–2)
- [ ] Resend account → verify sending domain (add their DNS records in Vercel DNS)
      → `RESEND_API_KEY`.

## 7. SMS — Arkesel or Hubtel (*later*, Phase 4)
- [ ] Create mNotify account, buy credits, get sender ID `SchoolSpec` approved → `MNOTIFY_API_KEY`, `MNOTIFY_SENDER_ID=SchoolSpec`; run `pnpm run db:migrate` (0038: SMS 5p). Details: docs/CONNECTIONS.md §4.

## 8. First deploy & platform login
- [ ] Vercel: import the GitHub repo, set all env vars above, deploy.
- [ ] Run migrations against Neon: locally set `DATABASE_URL` to the Neon URL, then
      `npm run db:migrate`, then seed plans only: `npx tsx --env-file=.env -e` —
      or simplest: run `npm run db:seed` once and delete the two demo schools in the
      platform console afterwards.
- [ ] Promote your account: sign up at `/signup` skipping school creation is not possible,
      so instead run against Neon:
      `psql "$DATABASE_URL" -c "update \"user\" set role='platform_admin', school_id=null where email='<your email>'"`.
- [ ] Open `admin.<your-domain>` — you should see the platform console.
- [ ] Add a Vercel Cron hitting `/api/cron/dunning` daily (route wraps `dunningSweep`;
      create it when enabling — one 10-line route).

## Notes
- Payments run in **fake mode** (instant success) until `PAYSTACK_SECRET_KEY` is set.
- Until `MNOTIFY_API_KEY` and `MNOTIFY_SENDER_ID` are set, no SMS is written or charged; the app, Telegram and email still go. SMS is the only paid channel (5p; Paystack's fee added on top of top-ups).
- Google button appears automatically once its two env vars exist.
- Report cards are print-to-PDF HTML today; the R2 pipeline is the swap-in when
  R2 creds exist (template unchanged).

## Test money vs real money
- **Test schools** (`schools.is_test`; St. Mary's): work normally but never count in the console's numbers. Toggle on the school's console page ("This is a test school"). Migration 0039 marks St. Mary's.
- **Go live** (Console → Settings → Real money): until pressed, every payment is test money and a banner says so. From the moment it is pressed, only money recorded from then counts — revenue, subscriptions, SMS sales, fees processed — and every real school's SMS balance starts from GHS 0. Nothing is deleted; earlier rows are shown as "test". It can be undone.
- Before going live: switch `PAYSTACK_SECRET_KEY` (and the public key) in Vercel to the **live** keys; the settings card shows which keys are in.
- The rule lives in `src/core/money-scope.ts` (`pnpm run check:money`).

## The term plan and test dates

- **Term plan** (`term_dates`, `/calendar/plan`): PTA, mid-term break, exams, scores due, report cards out. The
  rules are pure functions in `src/core/term-phase.ts` (`pnpm run check:plan`): the phase of the term, what Home
  asks for, the reminders. `getHolidayMap` treats the break as days off, so registers, badges and the record book follow it.
- **"Today" for a school** is `schoolToday(school)` in `src/core/clock.ts`, never `new Date()`. It is the real date,
  except for a test school (`schools.is_test`) with `settings.testDate` set.
- **Moving a test school**: School settings → Academics → Test date. Terms open and close to match
  (`src/core/test-clock.ts`). No SMS, email or Telegram leaves while a test date is on.
- **Test schools never message strangers.** Even on the real date, SMS and email go only to `settings.testContacts`
  (same card). Enforced when a message is routed and again when the outbox sends.
- A score sheet counts as finished when every child has an **exam** mark.
- `src/db/demo-year.sql` adds St. Mary's 2026/2027 with a full Term 1. It only adds, and running it twice changes nothing.
