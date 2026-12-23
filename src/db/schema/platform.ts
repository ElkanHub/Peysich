import {
  pgTable, text, timestamp, boolean, integer, jsonb, pgEnum, uniqueIndex, index,
} from "drizzle-orm/pg-core";

// ── Platform plane: no school_id here; these tables sit ABOVE tenants ──

export const schoolStatus = pgEnum("school_status", [
  "trial", "active", "past_due", "suspended", "expired", "archived",
]);

/** One row per school, bumped by DB triggers on every tenant-data write.
 *  Clients poll its version and refresh open pages when it moves — this is
 *  what makes a teacher's saved register appear on the admin's screen live. */
export const schoolPulse = pgTable("school_pulse", {
  schoolId: text("school_id").primaryKey(),
  version: integer("version").notNull().default(0),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const schools = pgTable("schools", {
  id: text("id").primaryKey(), // uuidv7, generated in app code
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(), // subdomain: {slug}.schoolspec.com
  status: schoolStatus("status").notNull().default("trial"),
  planKey: text("plan_key").notNull().default("trial"),
  // Branding for all deliverables (report cards, invoices, emails, SMS)
  branding: jsonb("branding").$type<{
    logoUrl?: string; motto?: string; address?: string; phone?: string;
    email?: string; primaryColor?: string; smsSenderId?: string;
    signatureLines?: string[];
  }>().notNull().default({}),
  // General settings: levels offered, attendance mode, student logins, etc.
  settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
  studentCap: integer("student_cap").notNull().default(50), // trial default
  storageCapMb: integer("storage_cap_mb").notNull().default(2048),
  trialEndsAt: timestamp("trial_ends_at"),
  // Platform plane (docs/MESSAGING_BUILD_PLAN.md §2): where the school is in
  // the pipeline, the owner's WhatsApp number, and the automatic-message pause.
  stage: text("stage").notNull().default("signed_up"), // signed_up|installing|setting_up|live|trial_ending|paying|past_due|suspended|left
  stageSince: timestamp("stage_since").notNull().defaultNow(),
  /** What the daily sweep last worked out. The sweep moves a school only when
   *  this changes, so a card dragged by hand stays where it was put. */
  stageAuto: text("stage_auto").notNull().default("signed_up"),
  /** In-person installation and training: none|requested|offered|paid|done. */
  installation: text("installation").notNull().default("none"),
  installFeePesewas: integer("install_fee_pesewas").notNull().default(0), // the fee quoted to this school
  ownerPhone: text("owner_phone"),
  autoMessagesPaused: boolean("auto_messages_paused").notNull().default(false),
  /** A test school (St. Mary's): works like any other, but none of its money,
   *  students or messages count in the console's numbers. */
  isTest: boolean("is_test").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const plans = pgTable("plans", {
  key: text("key").primaryKey(), // starter | standard | premium | custom:<school>
  name: text("name").notNull(),
  moduleKeys: jsonb("module_keys").$type<string[]>().notNull().default([]),
  studentCap: integer("student_cap"), // null = unlimited
  storageCapMb: integer("storage_cap_mb").notNull().default(2048),
  // Billing follows the school year: a term (4 months of cover — the term and
  // the holiday after it) or an academic year (12 months), counted from the
  // day of payment. See src/core/billing.ts.
  pricePerTermPesewas: integer("price_per_term_pesewas").notNull().default(0),
  pricePerYearPesewas: integer("price_per_year_pesewas").notNull().default(0), // one academic year
  /** @deprecated monthly billing was replaced by terms; kept for history */
  pricePerMonthPesewas: integer("price_per_month_pesewas").notNull().default(0),
  /** One-time installation and training, done in person at the school. */
  installFeePesewas: integer("install_fee_pesewas").notNull().default(0),
  active: boolean("active").notNull().default(true),
  /** Shown on the marketing page and in every school's Billing page. Custom
   *  (negotiated) plans are private: bound to ONE school via schoolId. */
  isPublic: boolean("is_public").notNull().default(true),
  schoolId: text("school_id"),
});

/** Requests from schools (and the public website): "build me a custom plan"
 *  and "I want to cancel — here's why". One shape, a kind column; every row
 *  is read by a person and carries a phone number to call. */
export const planRequests = pgTable("plan_requests", {
  id: text("id").primaryKey(),
  schoolId: text("school_id").references(() => schools.id, { onDelete: "set null" }),
  kind: text("kind").notNull(), // custom | cancel
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  schoolName: text("school_name"),
  moduleKeys: jsonb("module_keys").$type<string[]>().notNull().default([]),
  sizeBand: text("size_band"),
  estimatePesewas: integer("estimate_pesewas").notNull().default(0),
  cycle: text("cycle").notNull().default("monthly"),
  reason: text("reason"),   // cancel: the compulsory why
  message: text("message"), // free text — compulsory on cancel
  source: text("source").notNull().default("app"), // app | website
  status: text("status").notNull().default("new"), // new|contacted|negotiating|approved|declined|closed
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [index("plan_requests_status_idx").on(t.status, t.createdAt)]);

// Switchboard: per-school override of the plan's module set
export const switchMode = pgEnum("switch_mode", ["on", "off"]);
export const schoolModules = pgTable("school_modules", {
  schoolId: text("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
  moduleKey: text("module_key").notNull(),
  mode: switchMode("mode").notNull(),
  updatedBy: text("updated_by"),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("school_modules_pk").on(t.schoolId, t.moduleKey)]);

export const subscriptionStatus = pgEnum("subscription_status", [
  "active", "past_due", "canceled",
]);
export const subscriptions = pgTable("subscriptions", {
  id: text("id").primaryKey(),
  schoolId: text("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
  planKey: text("plan_key").notNull(),
  status: subscriptionStatus("status").notNull().default("active"),
  periodStart: timestamp("period_start").notNull(),
  periodEnd: timestamp("period_end").notNull(),
  cycle: text("cycle").notNull().default("term"), // term|year (monthly|yearly on rows from before terms)
  amountPesewas: integer("amount_pesewas").notNull().default(0),
  paystackCustomerCode: text("paystack_customer_code"),
  paystackSubscriptionCode: text("paystack_subscription_code"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [index("subscriptions_school_idx").on(t.schoolId)]);

// Platform-plane audit: every switchboard flip, suspension, impersonation
export const platformAuditLogs = pgTable("platform_audit_logs", {
  id: text("id").primaryKey(),
  actorUserId: text("actor_user_id").notNull(),
  action: text("action").notNull(), // e.g. "switchboard.set", "school.suspend"
  schoolId: text("school_id"),
  detail: jsonb("detail").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [index("platform_audit_school_idx").on(t.schoolId, t.createdAt)]);

/** Self-serve checkout intents (reference → what to fulfill on success). */
export const pendingCheckouts = pgTable("pending_checkouts", {
  reference: text("reference").primaryKey(),
  schoolId: text("school_id").notNull(),
  planKey: text("plan_key").notNull(),
  cycle: text("cycle").notNull().default("term"), // term|year
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** Marketing-page leads → platform pipeline (new → contacted → converted/lost). */
export const leads = pgTable("leads", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  schoolName: text("school_name"),
  phone: text("phone").notNull(),
  email: text("email"),
  message: text("message"),
  source: text("source").notNull().default("landing"),
  status: text("status").notNull().default("new"), // new|contacted|converted|lost
  note: text("note"),
  schoolId: text("school_id"), // the school this lead became, once converted
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [index("leads_status_idx").on(t.status, t.createdAt)]);

/** Platform → all-tenant broadcasts (delivered as announcements in every school). */
export const platformBroadcasts = pgTable("platform_broadcasts", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  sentBy: text("sent_by").notNull(),
  schoolsReached: integer("schools_reached").notNull().default(0),
  /** notice: lands in the feed and pings through the one door. promo: takes the screen on a fresh open. */
  kind: text("kind").notNull().default("notice"),
  roles: jsonb("roles").$type<string[]>().notNull().default(["admin"]),
  schoolIds: jsonb("school_ids").$type<string[] | null>(), // null = every live school
  ctaLabel: text("cta_label"), ctaUrl: text("cta_url"), imageUrl: text("image_url"),
  startsAt: timestamp("starts_at"), endsAt: timestamp("ends_at"),
  everyHours: integer("every_hours").notNull().default(24), // a promo shows again after this long
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** Console team & access (docs/12 §3.1): a row makes a console login a limited
 *  member who may open only `tabs`; no row = owner, everything. */
export const platformAccess = pgTable("platform_access", {
  userId: text("user_id").primaryKey(),
  tabs: jsonb("tabs").$type<string[]>().notNull().default([]),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});
