/**
 * Authenticated billing endpoints.
 *
 * Every function requires a signed-in user and only ever acts on that user's
 * own subscription — the caller can never pass someone else's id.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { PLANS, type BillingCycle, type Plan } from "@/lib/plans";

const checkoutInput = z.object({
  plan: z.enum(["pro", "business"]),
  cycle: z.enum(["monthly", "yearly"]),
  origin: z.string().url().max(300),
  seats: z.number().int().min(1).max(PLANS.business.limits.maxTeamMembers).default(1),
});

/** Starts a hosted checkout for the signed-in user. */
export const createCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => checkoutInput.parse(d))
  .handler(async ({ data, context }) => {
    const { getBillingProvider, BillingError } = await import("@/lib/billing/provider.server");
    const provider = getBillingProvider();
    if (!provider.configured) {
      return { ok: false as const, code: "PROVIDER_NOT_CONFIGURED", url: null };
    }

    const { data: sub, error: subError } = await context.supabase
      .from("subscriptions")
      .select("provider_customer_id, provider_subscription_id")
      .eq("user_id", context.userId)
      .maybeSingle();

    if (subError) return { ok: false as const, code: "STORAGE_ERROR", url: null };
    if (sub?.provider_subscription_id) return { ok: false as const, code: "EXISTING_SUBSCRIPTION", url: null };

    try {
      const { getRequest } = await import("@tanstack/react-start/server");
      const origin = new URL(process.env.APP_ORIGIN ?? getRequest().url).origin;
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: used, error: usageError } = await supabaseAdmin.rpc("billing_seat_usage", { _owner: context.userId });
      if (usageError || used === null) throw new BillingError("STORAGE_ERROR", "Seat usage unavailable.");
      if ((data.plan === "business" ? data.seats : 1) < used)
        throw new BillingError("SEATS_IN_USE", "Remove unused memberships before reducing seats.");
      const { url } = await provider.createCheckout({
        userId: context.userId,
        email: (context.claims as { email?: string } | null)?.email ?? null,
        plan: data.plan as Exclude<Plan, "free">,
        cycle: data.cycle as BillingCycle,
        seats: data.seats,
        customerId: (sub as { provider_customer_id?: string | null } | null)?.provider_customer_id ?? null,
        successUrl: `${origin}/profile?billing=success`,
        cancelUrl: `${origin}/pricing?billing=canceled`,
      });
      return { ok: true as const, code: null, url };
    } catch (e) {
      const code = e instanceof BillingError ? e.code : "PROVIDER_ERROR";
      console.error("[billing] checkout failed", e);
      return { ok: false as const, code, url: null };
    }
  });

/** Schedules or cancels the end-of-period cancellation. */
export const setCancelAtPeriodEnd = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ cancel: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: sub } = await context.supabase
      .from("subscriptions")
      .select("plan, status, provider, provider_subscription_id, cancel_at_period_end")
      .eq("user_id", context.userId)
      .maybeSingle();

    const row = sub as {
      plan: Plan;
      provider: string | null;
      provider_subscription_id: string | null;
    } | null;
    if (!row || row.plan === "free") return { ok: false as const, code: "NO_SUBSCRIPTION" };

    const { getBillingProvider } = await import("@/lib/billing/provider.server");
    const provider = getBillingProvider();

    if (row.provider_subscription_id && !provider.configured)
      return { ok: false as const, code: "PROVIDER_NOT_CONFIGURED" };
    if (provider.configured && row.provider_subscription_id) {
      try {
        if (data.cancel) await provider.cancel(row.provider_subscription_id, true);
        else await provider.resume(row.provider_subscription_id);
      } catch (e) {
        console.error("[billing] cancel toggle failed", e);
        return { ok: false as const, code: "PROVIDER_ERROR" };
      }
    }

    // Local mirror; the webhook remains authoritative when a provider is live.
    const { applySubscription, notifyBilling } = await import("@/lib/billing/sync.server");
    await applySubscription(context.userId, {
      cancel_at_period_end: data.cancel,
      canceled_at: data.cancel ? new Date().toISOString() : null,
    });
    if (data.cancel)
      await notifyBilling(context.userId, "cancellation_scheduled", row.plan, `${context.userId}:${Date.now()}`);

    return { ok: true as const, code: null };
  });

/** The signed-in user's payment history. */
export const listTransactions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("billing_transactions")
      .select("id, amount_cents, currency, status, plan, billing_cycle, description, invoice_url, occurred_at")
      .eq("user_id", context.userId)
      .order("occurred_at", { ascending: false })
      .limit(50);
    if (error) {
      console.error("[billing] history", error.message);
      return { transactions: [], error: "Billing history is unavailable right now." };
    }
    return { transactions: data ?? [], error: null };
  });

/** Whether online payments are switched on, so the UI can adapt. */
export const billingStatus = createServerFn({ method: "GET" }).handler(async () => {
  const { getBillingProvider } = await import("@/lib/billing/provider.server");
  const provider = getBillingProvider();
  return { provider: provider.name, configured: provider.configured };
});

/** Authoritative plan, limits and current usage for the signed-in user. */
export const getEntitlements = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { getUsage } = await import("@/lib/entitlements.server");
    return getUsage(context.supabase as never, context.userId);
  });

const FEATURE_KEYS = [
  "unlimited_agendas", "unlimited_events", "advanced_analytics", "advanced_exports",
  "advanced_reminders", "event_templates", "advanced_search", "integrations",
  "ai_assistant", "team_collaboration", "team_analytics", "task_assignment",
] as const;

/**
 * Server-side feature check. Premium actions call this before doing the work,
 * so a Free user cannot bypass the UI gate.
 */
export const checkFeature = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ feature: z.enum(FEATURE_KEYS) }).parse(d))
  .handler(async ({ data, context }) => {
    const { getPlan, isPlatformOwner } = await import("@/lib/entitlements.server");
    const { hasFeatureAccess, upgradeMessage } = await import("@/lib/entitlements");
    const [plan, owner] = await Promise.all([
      getPlan(context.supabase as never, context.userId),
      isPlatformOwner(context.supabase as never, context.userId),
    ]);
    // Le PLATFORM OWNER — l'exploitant du SaaS — n'est soumis a aucun plan.
    // assertFeature() et getUsage() le font deja ; cette fonction l'oubliait,
    // donc l'export etait refuse au proprietaire de la plateforme.
    const allowed = hasFeatureAccess(plan, data.feature, owner);
    return {
      allowed,
      plan,
      message: allowed ? null : upgradeMessage(data.feature),
    };
  });

/**
 * Upgrade or downgrade an existing paid subscription (Pro <-> Business, or a
 * cycle change). Free is reached by cancelling, never by a direct write.
 */
export const changePlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({
      plan: z.enum(["pro", "business"]),
      cycle: z.enum(["monthly", "yearly"]),
      origin: z.string().url().max(300),
      seats: z.number().int().min(1).max(PLANS.business.limits.maxTeamMembers).default(1),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: sub, error: subError } = await context.supabase
      .from("subscriptions")
      .select("plan, status, provider_subscription_id, provider_customer_id")
      .eq("user_id", context.userId)
      .maybeSingle();

    const row = sub as {
      plan: Plan;
      provider_subscription_id: string | null;
      provider_customer_id: string | null;
    } | null;

    const { getBillingProvider, BillingError } = await import("@/lib/billing/provider.server");
    const provider = getBillingProvider();
    if (!provider.configured) return { ok: false as const, code: "PROVIDER_NOT_CONFIGURED", url: null };

    if (subError) return { ok: false as const, code: "STORAGE_ERROR", url: null };
    try {
      const { getRequest } = await import("@tanstack/react-start/server");
      const origin = new URL(process.env.APP_ORIGIN ?? getRequest().url).origin;
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: used, error: usageError } = await supabaseAdmin.rpc("billing_seat_usage", { _owner: context.userId });
      if (usageError || used === null) throw new BillingError("STORAGE_ERROR", "Seat usage unavailable.");
      if ((data.plan === "business" ? data.seats : 1) < used)
        throw new BillingError("SEATS_IN_USE", "Remove unused memberships before reducing seats.");
      // No live subscription yet → a normal checkout starts one.
      if (!row?.provider_subscription_id) {
        const { url } = await provider.createCheckout({
          userId: context.userId,
          email: (context.claims as { email?: string } | null)?.email ?? null,
          plan: data.plan as Exclude<Plan, "free">,
          cycle: data.cycle as BillingCycle,
          seats: data.seats,
          customerId: row?.provider_customer_id ?? null,
          successUrl: `${origin}/profile?billing=success`,
          cancelUrl: `${origin}/pricing?billing=canceled`,
        });
        return { ok: true as const, code: null, url };
      }

      // Existing subscription → Stripe displays the price and requires confirmation.
      if (!row.provider_customer_id) throw new BillingError("PROVIDER_ERROR", "Missing customer.");
      const { url } = await provider.changePlan(
        row.provider_subscription_id, row.provider_customer_id, data.plan, data.cycle, data.seats,
        `${origin}/profile?billing=success`,
      );
      return { ok: true as const, code: null, url };
    } catch (e) {
      console.error("[billing] change plan failed", e);
      return { ok: false as const, code: e instanceof BillingError ? e.code : "PROVIDER_ERROR", url: null };
    }
  });
