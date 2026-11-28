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
import type { BillingCycle, Plan } from "@/lib/plans";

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
  /** Switches an existing subscription to another price. */
  changePlan(providerSubscriptionId: string, plan: Exclude<Plan, "free">, cycle: BillingCycle): Promise<void>;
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
          "line_items[0][quantity]": 1,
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

    async changePlan(id, plan, cycle) {
      const sub = await call(`/subscriptions/${id}`, undefined, "GET");
      const itemId = sub?.items?.data?.[0]?.id;
      if (!itemId) throw new BillingError("PROVIDER_ERROR", "The subscription could not be updated.");
      await call(
        `/subscriptions/${id}`,
        form({
          "items[0][id]": itemId,
          "items[0][price]": priceId(plan, cycle),
          proration_behavior: "create_prorations",
          "metadata[plan]": plan,
          "metadata[billing_cycle]": cycle,
        }),
      );
    },

    verifyWebhook(rawBody, headers) {
      const secret = process.env["STRIPE_WEBHOOK_SECRET"];
      const header = headers.get("stripe-signature");
      if (!secret || !header) return null;

      const parts = Object.fromEntries(
        header.split(",").map((kv) => kv.split("=", 2) as [string, string]),
      );
      const timestamp = parts["t"];
      const signature = parts["v1"];
      if (!timestamp || !signature) return null;

      // Reject replays older than 5 minutes.
      if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return null;

      const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
      const a = Buffer.from(signature);
      const b = Buffer.from(expected);
      if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

      const event = JSON.parse(rawBody);
      return { id: event.id as string, type: event.type as string, raw: event };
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
