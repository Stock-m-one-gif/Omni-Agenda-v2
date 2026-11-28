/**
 * Central plan / pricing configuration.
 * Change prices and limits here only — never hard-code them in components.
 * NOTE: this is presentation + client-side UX config. The database is the
 * source of truth for what a user is actually allowed to do.
 */

export type Plan = "free" | "pro" | "business";
export type BillingCycle = "monthly" | "yearly";
export type SubscriptionStatus =
  | "active"
  | "trialing"
  | "canceled"
  | "past_due"
  | "expired"
  | "incomplete";

export const CURRENCY = { code: "EUR", symbol: "€" } as const;

export interface PlanPrice {
  cycle: BillingCycle;
  amount: number; // in currency units
  suffix: string;
  badge?: string;
  note?: string;
}

export interface PlanConfig {
  id: Plan;
  name: string;
  tagline: string;
  cta: string;
  prices: PlanPrice[];
  highlights: string[];
  limits: PlanLimits;
}

/**
 * Every quantitative / qualitative limit of a plan.
 * This is the single place to change limits — nothing else hard-codes them.
 * The database (triggers + server functions) enforces the same values.
 */
export interface PlanLimits {
  agendas: number | null; // null = unlimited
  eventsPerMonth: number | null;
  reminderLeadTimes: number[]; // minutes
  multipleReminders: boolean;
  maxTeamMembers: number;
  storageMb: number;
  analyticsLevel: "basic" | "advanced" | "team";
  exportLevel: "none" | "full";
  aiAccess: "none" | "standard" | "priority";
  advancedNotifications: boolean;
  sharedAgendas: boolean;
  prioritySupport: boolean;
}

/** Every reminder lead time the product supports (minutes). */
export const ALL_LEAD_TIMES: number[] = [5, 15, 30, 60, 1440];

export const PLANS: Record<Plan, PlanConfig> = {
  free: {
    id: "free",
    name: "Free",
    tagline: "Basic personal organization.",
    cta: "Get Started",
    prices: [
      { cycle: "monthly", amount: 0, suffix: "/month" },
      { cycle: "yearly", amount: 0, suffix: "/year" },
    ],
    highlights: [
      "Up to 3 agendas + Agenda Global",
      "Month, week, day and list views",
      "Up to 100 events per month",
      "Basic tasks, priorities and due dates",
      "Reminders 15 & 30 minutes before",
      "Today, upcoming and overdue dashboard",
    ],
    limits: {
      agendas: 3,
      eventsPerMonth: 100,
      reminderLeadTimes: [15, 30],
      multipleReminders: false,
      maxTeamMembers: 1,
      storageMb: 50,
      analyticsLevel: "basic",
      exportLevel: "none",
      aiAccess: "none",
      advancedNotifications: false,
      sharedAgendas: false,
      prioritySupport: false,
    },
  },
  pro: {
    id: "pro",
    name: "Pro",
    tagline: "Advanced personal productivity.",
    cta: "Upgrade to Pro",
    prices: [
      { cycle: "monthly", amount: 4.99, suffix: "/month" },
      {
        cycle: "yearly",
        amount: 49.99,
        suffix: "/year",
        badge: "Best Value",
        note: "2 months free vs monthly",
      },
    ],
    highlights: [
      "Up to 10 personal agendas",
      "Unlimited events",
      "Custom colors, icons, reorder & archive",
      "Advanced search, filters and categories",
      "All reminder lead times + multiple reminders",
      "Advanced analytics, insights and reports",
      "CSV, Excel and PDF exports + data backup",
      "7-day free trial, cancel any time",
    ],
    limits: {
      agendas: 10,
      eventsPerMonth: null,
      reminderLeadTimes: [5, 15, 30, 60, 1440],
      multipleReminders: true,
      maxTeamMembers: 1,
      storageMb: 5000,
      analyticsLevel: "advanced",
      exportLevel: "full",
      aiAccess: "standard",
      advancedNotifications: true,
      sharedAgendas: false,
      prioritySupport: true,
    },
  },
  business: {
    id: "business",
    name: "Business",
    tagline: "Team collaboration and management.",
    cta: "Start Business",
    prices: [
      { cycle: "monthly", amount: 9.99, suffix: "/user/month" },
      {
        cycle: "yearly",
        amount: 99.99,
        suffix: "/user/year",
        badge: "Best Value",
        note: "2 months free vs monthly",
      },
    ],
    highlights: [
      "Everything in Pro, for every member",
      "Organizations, teams and roles",
      "Invite members by email",
      "Shared agendas and team Global Agenda",
      "Task assignment and team workload",
      "Team productivity analytics",
      "Organization-wide activity history",
      "Centralized billing and administration",
    ],
    limits: {
      agendas: null,
      eventsPerMonth: null,
      reminderLeadTimes: [5, 15, 30, 60, 1440],
      multipleReminders: true,
      maxTeamMembers: 25,
      storageMb: 25000,
      analyticsLevel: "team",
      exportLevel: "full",
      aiAccess: "priority",
      advancedNotifications: true,
      sharedAgendas: true,
      prioritySupport: true,
    },
  },
};

export const PLAN_ORDER: Plan[] = ["free", "pro", "business"];

export const planRank = (p: Plan) => PLAN_ORDER.indexOf(p);

/** Feature keys used for gating throughout the app. */
export type FeatureKey =
  | "unlimited_agendas"
  | "unlimited_events"
  | "advanced_analytics"
  | "advanced_exports"
  | "advanced_reminders"
  | "event_templates"
  | "advanced_search"
  | "integrations"
  | "ai_assistant"
  | "team_collaboration"
  | "team_analytics"
  | "task_assignment";

export const FEATURE_META: Record<
  FeatureKey,
  { label: string; requires: Plan; description: string }
> = {
  unlimited_agendas: {
    label: "More agendas",
    requires: "pro",
    description: "Pro raises your personal agendas to 10; Business makes them unlimited.",
  },
  unlimited_events: {
    label: "Unlimited events",
    requires: "pro",
    description: "Remove the 100 events per month cap and plan as far ahead as you like.",
  },
  advanced_analytics: {
    label: "Advanced analytics",
    requires: "pro",
    description: "Weekly overviews, time distribution, completion rates and week-over-week insights.",
  },
  advanced_exports: {
    label: "Advanced exports",
    requires: "pro",
    description: "Export your agenda to CSV, Excel and PDF, and back up your data any time.",
  },
  advanced_reminders: {
    label: "Advanced reminders",
    requires: "pro",
    description: "Reminders from 5 minutes to 1 day ahead, multiple reminders and a daily agenda digest.",
  },
  event_templates: {
    label: "Event templates",
    requires: "pro",
    description: "Save the events you repeat and reuse them in one click.",
  },
  advanced_search: {
    label: "Advanced search & filters",
    requires: "pro",
    description: "Filter by agenda, type, priority, status and date range across everything.",
  },
  integrations: {
    label: "Calendar integrations",
    requires: "pro",
    description: "Connect Google Calendar, Outlook and Apple Calendar to keep everything in sync.",
  },
  ai_assistant: {
    label: "AI assistant",
    requires: "pro",
    description: "Ask about your day, schedule meetings and organize your week in plain language.",
  },
  team_collaboration: {
    label: "Team collaboration",
    // Décision produit : l'espace Équipe est réservé à BUSINESS.
    // Le Platform Owner (l'exploitant du SaaS) y accède quel que soit son plan,
    // via is_platform_owner() — voir PLATFORM_OWNER_LIMITS.
    requires: "business",
    description: "Organizations, members, roles and shared agendas for your whole team.",
  },
  team_analytics: {
    label: "Team analytics",
    requires: "business",
    description: "Team productivity, workload balance and completion rates across members.",
  },
  task_assignment: {
    label: "Task assignment",
    requires: "business",
    description: "Assign tasks to members and follow them through To Do, In Progress and Done.",
  },
};

/** Feature comparison matrix for the pricing page. */
export const COMPARISON: { section: string; rows: { label: string; free: string | boolean; pro: string | boolean; business: string | boolean }[] }[] = [
  {
    section: "Agendas & events",
    rows: [
      { label: "Personal agendas", free: "3", pro: "10", business: "Unlimited" },
      { label: "Agenda Global", free: true, pro: true, business: true },
      { label: "Events per month", free: "100", pro: "Unlimited", business: "Unlimited" },
      { label: "Month / week / day / list views", free: true, pro: true, business: true },
      { label: "Custom colors, icons & ordering", free: false, pro: true, business: true },
      { label: "Event templates", free: false, pro: true, business: true },
    ],
  },
  {
    section: "Productivity",
    rows: [
      { label: "Tasks, priorities & due dates", free: true, pro: true, business: true },
      { label: "Advanced search & filters", free: false, pro: true, business: true },
      { label: "Reminder lead times", free: "15 & 30 min", pro: "5 min – 1 day", business: "5 min – 1 day" },
      { label: "Multiple reminders per event", free: false, pro: true, business: true },
      { label: "AI assistant", free: false, pro: true, business: true },
    ],
  },
  {
    section: "Analytics & data",
    rows: [
      { label: "Basic dashboard statistics", free: true, pro: true, business: true },
      { label: "Advanced analytics & insights", free: false, pro: true, business: true },
      { label: "CSV / Excel / PDF exports", free: false, pro: true, business: true },
      { label: "Calendar integrations", free: false, pro: true, business: true },
    ],
  },
  {
    section: "Teams",
    rows: [
      { label: "Team members", free: "—", pro: "—", business: "25" },
      { label: "Organizations & members", free: false, pro: false, business: true },
      { label: "Shared agendas & team Global Agenda", free: false, pro: false, business: true },
      { label: "Task assignment", free: false, pro: false, business: true },
      { label: "Team productivity analytics", free: false, pro: false, business: true },
      { label: "Organization activity history", free: false, pro: false, business: true },
    ],
  },
];

export const formatPrice = (amount: number) =>
  amount === 0 ? `${CURRENCY.symbol}0` : `${CURRENCY.symbol}${amount.toFixed(2)}`;
