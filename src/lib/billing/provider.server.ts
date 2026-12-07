/**
 * Payment-provider abstraction (server only).
 *
 * All provider specifics live behind this interface so the rest of the app
 * never talks to a payment API directly. Today a Stripe REST driver is
 * implemented (no SDK — Worker-safe `fetch`), plus a "not configured" driver
 * that fails loudly instead of faking successful payments.
 *
 * Required secrets for live/sandbox Stripe:
 *   STRIPE_SECRET_KEY          sk_test_... in sandbox, sk_live_... in production
 *   STRIPE_WEBHOOK_SECRET      whsec_... from the webhook endpoint
 *   STRIPE_PRICE_PRO_MONTHLY / STRIPE_PRICE_PRO_YEARLY
 *   STRIPE_PRICE_BUSINESS_MONTHLY / STRIPE_PRICE_BUSINESS_YEARLY
 * Optional:
 *   BILLING_PROVIDER           "stripe" | "none" (auto-detected when omitted)
 */
import { createHmac, timingSafeEqual } from "crypto";
import { PLANS, type BillingCycle, type Plan } from "@/lib/plans";

export class BillingError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

export interface CheckoutRequest {
  userId: string;
  email: string | null;
  plan: Exclude<Plan, "free">;
  cycle: BillingCycle;
  customerId: string | null;
  seats: number;
  successUrl: string;
  cancelUrl: string;
}

/** Normalized webhook event every driver produces. */
export interface ProviderEvent {
  id: string;
  type: string;
  raw: Record<string, unknown>;
}

export interface BillingProvider {
  readonly name: string;
  readonly configured: boolean;
  createCheckout(req: CheckoutRequest): Promise<{ url: string }>;
  /** Schedules a cancellation at period end, or cancels immediately. */
  cancel(providerSubscriptionId: string, atPeriodEnd: boolean): Promise<void>;
  /** Undoes a scheduled cancellation. */
  resume(providerSubscriptionId: string): Promise<void>;
  /** Opens a hosted confirmation for a plan/quantity change. */
  changePlan(providerSubscriptionId: string, customerId: string, plan: Exclude<Plan, "free">, cycle: BillingCycle, seats: number, returnUrl: string): Promise<{ url: string }>;
  readSubscription(id: string): Promise<Record<string, unknown>>;
  verifyWebhook(rawBody: string, headers: Headers): ProviderEvent | null;
}

/* ------------------------------------------------------------------ */
/* Driver: not configured yet                                          */
/* ------------------------------------------------------------------ */

const notConfigured = (): never => {
  throw new BillingError(
    "PROVIDER_NOT_CONFIGURED",
    "Online payments are not switched on yet for this workspace.",
  );
};

const noProvider: BillingProvider = {
  name: "none",
  configured: false,
  createCheckout: async () => notConfigured(),
  cancel: async () => notConfigured(),
  resume: async () => notConfigured(),
  changePlan: async () => notConfigured(),
  readSubscription: async () => notConfigured(),
  verifyWebhook: () => null,
};

/* ------------------------------------------------------------------ */
/* Driver: Stripe (REST over fetch)                                    */
/* ------------------------------------------------------------------ */

const STRIPE_API = "https://api.stripe.com/v1";

const form = (obj: Record<string, string | number | boolean | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) if (v !== undefined) p.append(k, String(v));
  return p;
};

export const billingQuantity = (plan: Exclude<Plan, "free">, seats: number) => {
  if (!Number.isInteger(seats) || seats < 1 || seats > PLANS.business.limits.maxTeamMembers)
    throw new BillingError("INVALID_SEATS", "Invalid seat quantity.");
  return plan === "business" ? seats : 1;
};

/** Stripe price IDs, not mutable metadata, determine paid entitlements. */
export function stripePricePlan(id: unknown): { plan: Exclude<Plan, "free">; cycle: BillingCycle } | null {
  if (typeof id !== "string" || !id) return null;
  for (const plan of ["pro", "business"] as const) {
    for (const cycle of ["monthly", "yearly"] as const) {
      if (process.env[`STRIPE_PRICE_${plan.toUpperCase()}_${cycle.toUpperCase()}`] === id) return { plan, cycle };
    }
  }
  return null;
}

const stripeDriver = (secretKey: string): BillingProvider => {
  const call = async (path: string, body?: URLSearchParams, method = "POST") => {
    const res = await fetch(`${STRIPE_API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body?.toString(),
    });
    const json = (await res.json()) as any;
    if (!res.ok) {
      // Provider details are logged server-side only.
      console.error("[billing] stripe error", path, json?.error?.message);
      throw new BillingError("PROVIDER_ERROR", "The payment provider rejected the request.");
    }
    return json;
  };

  const priceId = (plan: Exclude<Plan, "free">, cycle: BillingCycle) => {
    const key = `STRIPE_PRICE_${plan.toUpperCase()}_${cycle.toUpperCase()}`;
    const id = process.env[key];
    if (!id) throw new BillingError("PRICE_NOT_CONFIGURED", "This plan is not available for purchase yet.");
    return id;
  };

  return {
    name: "stripe",
    configured: true,

    async createCheckout(req) {
      const session = await call(
        "/checkout/sessions",
        form({
          mode: "subscription",
          "line_items[0][price]": priceId(req.plan, req.cycle),
          "line_items[0][quantity]": billingQuantity(req.plan, req.seats),
          success_url: req.successUrl,
          cancel_url: req.cancelUrl,
          client_reference_id: req.userId,
          customer: req.customerId ?? undefined,
          customer_email: req.customerId ? undefined : req.email ?? undefined,
          "metadata[user_id]": req.userId,
          "metadata[plan]": req.plan,
          "metadata[billing_cycle]": req.cycle,
          "subscription_data[metadata][user_id]": req.userId,
          "subscription_data[metadata][plan]": req.plan,
          "subscription_data[metadata][billing_cycle]": req.cycle,
        }),
      );
      return { url: session.url as string };
    },

    async cancel(id, atPeriodEnd) {
      if (atPeriodEnd) await call(`/subscriptions/${id}`, form({ cancel_at_period_end: true }));
      else await call(`/subscriptions/${id}`, undefined, "DELETE");
    },

    async resume(id) {
      await call(`/subscriptions/${id}`, form({ cancel_at_period_end: false }));
    },

    async changePlan(id, customerId, plan, cycle, seats, returnUrl) {
      const configuration = process.env.STRIPE_PORTAL_CONFIGURATION_ID;
      if (!configuration) throw new BillingError("PORTAL_NOT_CONFIGURED", "Subscription changes are not configured.");
      const sub = await call(`/subscriptions/${id}`, undefined, "GET");
      const item = sub?.items?.data?.[0];
      if (sub?.customer !== customerId || sub?.items?.data?.length !== 1 || !item?.id)
        throw new BillingError("PROVIDER_ERROR", "The subscription could not be updated.");
      const session = await call("/billing_portal/sessions", form({
        customer: customerId,
        configuration,
        return_url: returnUrl,
        "flow_data[type]": "subscription_update_confirm",
        "flow_data[subscription_update_confirm][subscription]": id,
        "flow_data[subscription_update_confirm][items][0][id]": item.id,
        "flow_data[subscription_update_confirm][items][0][price]": priceId(plan, cycle),
        "flow_data[subscription_update_confirm][items][0][quantity]": billingQuantity(plan, seats),
        "flow_data[after_completion][type]": "redirect",
        "flow_data[after_completion][redirect][return_url]": returnUrl,
      }));
      if (typeof session.url !== "string") throw new BillingError("PROVIDER_ERROR", "No confirmation URL.");
      return { url: session.url };
    },

    async readSubscription(id) {
      if (!/^sub_[a-zA-Z0-9]+$/.test(id)) throw new BillingError("PROVIDER_ERROR", "Invalid subscription.");
      return call(`/subscriptions/${id}`, undefined, "GET");
    },

    verifyWebhook(rawBody, headers) {
      const secret = process.env["STRIPE_WEBHOOK_SECRET"];
      const header = headers.get("stripe-signature");
      if (!secret || !header) return null;

      const parts = header.split(",").map((kv) => kv.trim().split("=", 2));
      const timestamp = parts.find(([key]) => key === "t")?.[1];
      const signatures = parts.filter(([key]) => key === "v1").map(([, value]) => value);
      if (!timestamp || !/^\d+$/.test(timestamp) || !signatures.length) return null;
      const seconds = Number(timestamp);
      if (!Number.isSafeInteger(seconds) || Math.abs(Date.now() / 1000 - seconds) > 300) return null;

      const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest();
      if (!signatures.some((signature) => {
        if (!signature || !/^[a-f0-9]{64}$/i.test(signature)) return false;
        return timingSafeEqual(Buffer.from(signature, "hex"), expected);
      })) return null;

      try {
        const event = JSON.parse(rawBody);
        if (typeof event?.id !== "string" || typeof event?.type !== "string") return null;
        return { id: event.id, type: event.type, raw: event };
      } catch { return null; }
    },
  };
};

/** Resolves the active provider from the environment. Never throws. */
export const getBillingProvider = (): BillingProvider => {
  const explicit = process.env["BILLING_PROVIDER"];
  const stripeKey = process.env["STRIPE_SECRET_KEY"];
  if (explicit === "none") return noProvider;
  if (stripeKey && (explicit === "stripe" || !explicit)) return stripeDriver(stripeKey);
  return noProvider;
};
