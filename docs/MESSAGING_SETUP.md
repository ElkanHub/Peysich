# Messaging: what you set up yourself

Everything outside the code that has to exist before the messaging system can run.
In the order to do it. Each item says what it unlocks, so the code can be built
and switched on piece by piece. The build plan itself is `MESSAGING_BUILD_PLAN.md`;
the prices are in `MESSAGING_COSTS.md`.

Nothing here needs the business to be registered except the one step marked so.

---

## 0 · The decisions

| Decision | In the build |
|---|---|
| Paid channel | **SMS only, by mNotify.** WhatsApp was removed (Dec 2026) |
| Price of an SMS | **5 pesewas per 160-letter part** (mNotify costs ~2.7–3.5p). Editable in Platform Settings |
| Price of Telegram, the app's notification, email | **Free** |
| SMS sender | **One shared sender ID, "SchoolSpec"** (`MNOTIFY_SENDER_ID`). Every SMS starts with or contains the school's name; the app adds it when a text lacks it |
| SMS text | **Plain SMS letters only** — no em dashes, curly quotes or "…": one such character halves the letters per SMS. `pnpm run check:messaging` fails if a template has one |
| What the plan fee covers | **Nothing messaging-related.** The fee is software only |
| What the wallet pays for | **Every SMS the school sends**, including to teachers |
| When the wallet is empty | SMS are **held** and send by themselves after a top-up (held up to 7 days). The free channels still go. **Emergencies and absence alerts still go**, overdrawing up to GHS 20 |
| Starting credit for a new school | **None** (GHS 0). Editable in Platform Settings |
| Does the balance expire | **Never.** Non-refundable, as the refund page says |
| Paystack's fee on top-ups | **Added on top** (1.95%, Paystack's formula): a GHS 20 bundle charges GHS 20.41 and credits GHS 20 |
| Channel order | App notification, Telegram and email (with papers) free; then **one SMS** when there is a phone |
| Free text (notices, announcements, emergencies) | **Lives in the app.** The SMS carries the title and a one-tap link. Phone-only parents get the full text |
| Platform to schools | **Email** for what they keep, **an SMS to the head** for what they must see today (SchoolSpec pays) |
| mNotify credit | **Watched hourly** against what all schools prepaid; alerts on Telegram, SMS to the ops phone and `OPS_EMAIL`. An SMS that fails because mNotify is empty **waits** instead of failing |
| Minimum top-up | **GHS 20** (400 SMS) |

---

## 1 · mNotify (SMS) — do first, unlocks everything in cedis

The app uses BMS API v2. SMS outbox rows wait until both `MNOTIFY_API_KEY` and `MNOTIFY_SENDER_ID` are set.

1. Create a BMS account, enable an API v2 key, and buy SMS credits.
2. Set `MNOTIFY_SENDER_ID` to your approved sender name (11 characters max). Register each school's custom sender ID on the same account before using it; a school-specific setting overrides this default.
3. Because the app sends login credentials by SMS, ask mNotify to approve the appropriate sender ID for OTP/login messages with the correct app URL. Confirm the login message format with mNotify before switching live traffic.
4. Check your current SMS cost per segment and update the platform's SMS provider cost in **Platform → Settings**. The existing estimate is based on Arkesel and must not be treated as mNotify pricing.
5. Add `MNOTIFY_API_KEY` and `MNOTIFY_SENDER_ID` in Vercel and redeploy. Remove the old Arkesel key from Vercel separately. Send a test SMS to your own Ghana number, check the outbox and the mNotify delivery report, then test a login message.

**Unlocks:** steps 1 to 4 of the build (wallet, pings, links, everything by SMS).

## 2 · Resend (email) — thirty minutes, unlocks the platform plane

1. In Resend, add the domain **`send.schoolspec.com`** (a subdomain, so bounces never touch your main domain's reputation).
2. Resend shows three DNS records: SPF (TXT), DKIM (TXT or CNAME) and the return-path (CNAME). Add them in **Vercel → Domains → schoolspec.com → DNS Records**, since Vercel runs the domain's DNS now.
3. Add a DMARC record on the root: TXT at `_dmarc.schoolspec.com` with value `v=DMARC1; p=quarantine; rua=mailto:dmarc@schoolspec.com`. Start with `p=none` for two weeks if you want to watch first.
4. Wait for Resend to show the domain **Verified**.
5. Set these in Vercel: `EMAIL_FROM=notices@send.schoolspec.com`, `EMAIL_BILLING_FROM=billing@send.schoolspec.com`, `EMAIL_REPLY_TO=hello@schoolspec.com`. Make sure `hello@schoolspec.com` is a real inbox someone reads (Namecheap Private Email, or forward it to Gmail).
6. Stay on the free plan: 3,000 emails a month, 100 a day. That covers about 100 schools of platform mail. Move to Pro ($20) when the daily cap bites.

**Unlocks:** every platform-to-school email; parent-facing document emails already work and simply get the new sender.

## 3 · Telegram — ten minutes, free

1. In Telegram, open **@BotFather**, send `/newbot`. Name: **SchoolSpec**. Username: something like `schoolspec_bot`.
2. Copy the token into Vercel as `TELEGRAM_BOT_TOKEN`.
3. Send `/setdescription` ("School notices, free, from your school on SchoolSpec") and `/setuserpic` with the logo.
4. Create a second bot the same way for **your own alerts**, username like `schoolspec_ops_bot`, token in Vercel as `TELEGRAM_OPS_TOKEN`. Send it `/start` from your phone; the code will capture your chat id on first run.

**Unlocks:** free staff and parent notifications, and your operator alerts (leads, sign-ups, failed payments, suspensions).

## 4 · Paystack — for wallet top-ups

Already set up for subscriptions. Confirm the **webhook URL** is `https://schoolspec.com/api/webhooks/paystack` and enabled for live mode. Top-ups use the same webhook (reference prefix `wal-`). The fee is added on top automatically (Platform Settings → "Paystack fee added to top-ups", 195 = 1.95%).

**Unlocks:** top-ups by MoMo and card.

## 6 · In the app

- **Sign-up** asks for the owner's phone (labelled WhatsApp number): platform SMS to the head go there. Existing schools: School settings → School & identity.
- **Billing → SMS balance**: the balance in SMS and cedis, how long it lasts, bundles with the Paystack fee shown, SMS waiting for a top-up.
- **Announcements → Message all parents**: letters and SMS per message, free vs SMS split, cost, balance after; **Send and top up** when short.
- **A parent's page / My account → Free messages on Telegram**: the link that moves a parent off SMS.
- The per-school SMS sender name setting is gone: every school shares `SchoolSpec`.

## 8 · The environment variables, all in one place

| Variable | From |
|---|---|
| `MNOTIFY_API_KEY` | mNotify BMS API v2 key |
| `MNOTIFY_SENDER_ID` | The approved sender name every school shares: `SchoolSpec` |
| `RESEND_API_KEY` | Resend (exists) |
| `EMAIL_FROM`, `EMAIL_BILLING_FROM`, `EMAIL_REPLY_TO` | Section 2 |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_OPS_TOKEN` | Section 3 |
| `MESSAGING_LINK_SECRET` | Any long random string; signs the Telegram link tokens and the Telegram webhook secret |
| `CRON_SECRET` | Any long random string. Vercel sends it to the daily sweep at 07:00. **The outbox worker must be called every minute** by cron-job.org: GET `https://schoolspec.com/api/cron/outbox` with `Authorization: Bearer <CRON_SECRET>` — it sends big batches and retries, releases nothing on its own but sends what top-ups release, and checks the mNotify credit hourly |
| `OPS_PHONE` | Your number: shown in platform messages, and gets the low-credit SMS |
| `OPS_EMAIL` | Optional: also gets the low-credit alert by email |

The old `WHATSAPP_*` variables and `SMS_API_KEY` (Arkesel) are no longer read; delete them in Vercel.

### In the console, once the variables are set

- **Settings → Connect Telegram bots** points both bots' webhooks at the site. Then send `/start` to the ops bot from your phone; that chat gets the alerts.
- **Settings → Messaging prices**: SMS price (5p) and your mNotify cost per SMS.
- **Settings → Messaging settings**: overdraft, starting credit, the Paystack fee, the spare-credit alert level (SMS), the ops phone.
- **Messaging → SMS provider · mNotify**: mNotify credit against what schools prepaid, spare, days left, SMS waiting for credit, per school. **Check now** reads it at once.
- After deploying, run `pnpm run db:migrate` against Neon: migration `0038_sms_only` sets the SMS price to 5p (if it was still 6p), removes the WhatsApp price, and sets the starting credit to 0 (if it was still GHS 20).

## 9 · Order, and what each step switches on

| You do | Switches on |
|---|---|
| 1 mNotify key + sender ID in Vercel, credit bought | SMS (until then no SMS is written or charged; the free channels still go) |
| 2 Resend domain | Platform emails, receipts, the welcome |
| 3 Telegram bots | Free staff and parent channel; your alerts |
| 4 Paystack webhook check | Top-ups |
| 5 cron-job.org every minute | Big batches, retries, the hourly mNotify credit check |
