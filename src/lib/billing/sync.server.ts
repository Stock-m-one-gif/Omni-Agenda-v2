/**
 * Subscription synchronization (server only).
 *
 * The payment provider is the source of truth: every state change here is
 * triggered by a verified webhook, never by the browser. Also owns billing
 * notifications, which reuse the existing OmniAgenda notifications table.
 */
import type { Plan, BillingCycle, SubscriptionStatus } from "@/lib/plans";
import { PLANS } from "@/lib/plans";

type Admin = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];

const admin = async (): Promise<Admin> =>
  (await import("@/integrations/supabase/client.server")).supabaseAdmin;

export type BillingNotificationKind =
  | "subscription_activated"
  | "payment_succeeded"
  | "payment_failed"
  | "subscription_renewed"
  | "cancellation_scheduled"
  | "subscription_canceled"
  | "subscription_expiring"
  | "plan_changed";

const NOTIF_COPY: Record<BillingNotificationKind, (plan: Plan) => { title: string; body: string }> = {
  subscription_activated: (p) => ({
    title: `${PLANS[p].name} plan activated`,
    body: "Your subscription is active — every feature of your plan is unlocked.",
  }),
  payment_succeeded: (p) => ({
    title: "Payment received",
    body: `Thank you — your ${PLANS[p].name} payment went through.`,
  }),
  payment_failed: () => ({
    title: "Payment failed",
    body: "We could not take your last payment. Update your payment method to keep your plan.",
  }),
  subscription_renewed: (p) => ({
    title: `${PLANS[p].name} plan renewed`,
    body: "Your subscription was renewed for another billing period.",
  }),
  cancellation_scheduled: (p) => ({
    title: "Cancellation scheduled",
    body: `Your ${PLANS[p].name} plan stays active until the end of the current period.`,
  }),
  subscription_canceled: () => ({
    title: "Subscription canceled",
    body: "Your account is back on the Free plan. You can resubscribe at any time.",
  }),
  subscription_expiring: (p) => ({
    title: `${PLANS[p].name} plan ending soon`,
    body: "Your subscription ends soon. Renew to keep your premium features.",
  }),
  plan_changed: (p) => ({
    title: `You are now on ${PLANS[p].name}`,
    body: "Your plan was updated and the new limits apply immediately.",
  }),
};

/** Writes a billing notification into the existing notifications system. */
export const notifyBilling = async (
  userId: string,
  kind: BillingNotificationKind,
  plan: Plan,
  dedupeKey: string,
) => {
  const copy = NOTIF_COPY[kind](plan);
  const db = await admin();
  const { error } = await db.from("notifications").insert({
    user_id: userId,
    kind: "billing",
    title: copy.title,
    body: copy.body,
    fire_at: new Date().toISOString(),
    dedupe_key: `billing:${kind}:${dedupeKey}`,
  });
  // A duplicate dedupe_key simply means the notification already exists.
  if (error && !/duplicate key/i.test(error.message)) console.error("[billing] notify", error.message);
};

export interface SubscriptionPatch {
  plan?: Plan;
  seats?: number;
  status?: SubscriptionStatus;
  billing_cycle?: BillingCycle | null;
  provider?: string;
  provider_customer_id?: string | null;
  provider_subscription_id?: string | null;
  current_period_start?: string | null;
  current_period_end?: string | null;
  cancel_at_period_end?: boolean;
  canceled_at?: string | null;
  ended_at?: string | null;
  started_at?: string;
}

/** Upserts the user's single subscription row and logs the change. */
export const applySubscription = async (userId: string, patch: SubscriptionPatch) => {
  const db = await admin();
  const { data: existing } = await db
    .from("subscriptions")
    .select("id, plan")
    .eq("user_id", userId)
    .maybeSingle();

  if (existing) {
    const { error } = await db.from("subscriptions").update(patch).eq("id", existing.id);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await db.from("subscriptions").insert({ user_id: userId, ...patch });
    if (error) throw new Error(error.message);
  }

  if (patch.plan && patch.plan !== existing?.plan) {
    await db.from("subscription_events").insert({
      user_id: userId,
      subscription_id: existing?.id ?? null,
      event_type: "plan_changed",
      from_plan: (existing?.plan as Plan) ?? "free",
      to_plan: patch.plan,
      provider: patch.provider ?? null,
    });
  }
  return { previousPlan: (existing?.plan as Plan) ?? "free" };
};

export interface TransactionInput {
  userId: string;
  provider: string;
  providerPaymentId?: string | null;
  providerInvoiceId?: string | null;
  amountCents: number;
  currency: string;
  status: "succeeded" | "failed" | "pending" | "refunded";
  plan?: Plan | null;
  cycle?: BillingCycle | null;
  description?: string | null;
  invoiceUrl?: string | null;
  failureReason?: string | null;
  occurredAt?: string;
}

/** Idempotent: the same provider payment id is never stored twice. */
export const recordTransaction = async (tx: TransactionInput) => {
  const db = await admin();
  const { data: sub } = await db
    .from("subscriptions")
    .select("id")
    .eq("user_id", tx.userId)
    .maybeSingle();

  const { error } = await db.from("billing_transactions").upsert(
    {
      user_id: tx.userId,
      subscription_id: sub?.id ?? null,
      provider: tx.provider,
      provider_payment_id: tx.providerPaymentId ?? null,
      provider_invoice_id: tx.providerInvoiceId ?? null,
      amount_cents: tx.amountCents,
      currency: tx.currency,
      status: tx.status,
      plan: tx.plan ?? null,
      billing_cycle: tx.cycle ?? null,
      description: tx.description ?? null,
      invoice_url: tx.invoiceUrl ?? null,
      failure_reason: tx.failureReason ?? null,
      occurred_at: tx.occurredAt ?? new Date().toISOString(),
    },
    { onConflict: "provider,provider_payment_id", ignoreDuplicates: true },
  );
  if (error && !/duplicate key/i.test(error.message)) console.error("[billing] tx", error.message);
};

/** Finds the app user behind a provider object. */
export const resolveUserId = async (
  metadataUserId: string | undefined | null,
  customerId: string | undefined | null,
  subscriptionId: string | undefined | null,
): Promise<string | null> => {
  if (metadataUserId) return metadataUserId;
  const db = await admin();
  if (subscriptionId) {
    const { data } = await db
      .from("subscriptions")
      .select("user_id")
      .eq("provider_subscription_id", subscriptionId)
      .maybeSingle();
    if (data?.user_id) return data.user_id;
  }
  if (customerId) {
    const { data } = await db
      .from("subscriptions")
      .select("user_id")
      .eq("provider_customer_id", customerId)
      .maybeSingle();
    if (data?.user_id) return data.user_id;
  }
  return null;
};
