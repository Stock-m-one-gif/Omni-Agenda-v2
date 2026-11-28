/**
 * Payment provider webhook — the source of truth for subscription state.
 *
 * Security: the raw body signature is verified before anything is parsed or
 * written; unsigned or replayed requests are rejected with 401.
 * Idempotency: each provider event id is recorded once in
 * billing_webhook_events; repeats return 200 without reprocessing.
 */
import { createFileRoute } from "@tanstack/react-router";
import type { BillingCycle, Plan, SubscriptionStatus } from "@/lib/plans";

const STATUS_MAP: Record<string, SubscriptionStatus> = {
  active: "active",
  trialing: "trialing",
  past_due: "past_due",
  unpaid: "past_due",
  canceled: "canceled",
  incomplete: "incomplete",
  incomplete_expired: "expired",
  paused: "expired",
};

const iso = (unix?: number | null) => (unix ? new Date(unix * 1000).toISOString() : null);

export const Route = createFileRoute("/api/public/billing/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const rawBody = await request.text();
        const { getBillingProvider } = await import("@/lib/billing/provider.server");
        const provider = getBillingProvider();

        const event = provider.verifyWebhook(rawBody, request.headers);
        if (!event) return new Response("Invalid signature", { status: 401 });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

        // Idempotency guard: a unique (provider, event_id) makes this a no-op on repeats.
        const { error: dupErr } = await supabaseAdmin.from("billing_webhook_events").insert({
          provider: provider.name,
          event_id: event.id,
          event_type: event.type,
          payload: event.raw as never,
          status: "processing",
        });
        if (dupErr) {
          if (/duplicate key/i.test(dupErr.message)) return new Response("ok (duplicate)");
          console.error("[billing] webhook log", dupErr.message);
          return new Response("Storage error", { status: 500 });
        }

        const finish = async (status: "processed" | "ignored" | "failed", error?: string) => {
          await supabaseAdmin
            .from("billing_webhook_events")
            .update({ status, error: error ?? null, processed_at: new Date().toISOString() })
            .eq("provider", provider.name)
            .eq("event_id", event.id);
        };

        try {
          const { applySubscription, recordTransaction, notifyBilling, resolveUserId } = await import(
            "@/lib/billing/sync.server"
          );
          const obj = (event.raw as any)?.data?.object ?? {};
          const meta = obj.metadata ?? {};
          const plan = (meta.plan as Plan) || null;
          const cycle = (meta.billing_cycle as BillingCycle) || null;

          switch (event.type) {
            case "checkout.session.completed": {
              const userId = await resolveUserId(
                meta.user_id ?? obj.client_reference_id,
                obj.customer,
                obj.subscription,
              );
              if (!userId || !plan) break;
              await applySubscription(userId, {
                plan,
                status: "active",
                billing_cycle: cycle,
                provider: provider.name,
                provider_customer_id: obj.customer ?? null,
                provider_subscription_id: obj.subscription ?? null,
                cancel_at_period_end: false,
                canceled_at: null,
                ended_at: null,
                started_at: new Date().toISOString(),
              });
              await notifyBilling(userId, "subscription_activated", plan, event.id);
              break;
            }

            case "customer.subscription.created":
            case "customer.subscription.updated": {
              const userId = await resolveUserId(meta.user_id, obj.customer, obj.id);
              if (!userId) break;
              const status = STATUS_MAP[obj.status as string] ?? "active";
              const nextPlan = plan ?? undefined;
              const { previousPlan } = await applySubscription(userId, {
                ...(nextPlan ? { plan: nextPlan } : {}),
                status,
                billing_cycle: cycle,
                provider: provider.name,
                provider_customer_id: obj.customer ?? null,
                provider_subscription_id: obj.id ?? null,
                current_period_start: iso(obj.current_period_start),
                current_period_end: iso(obj.current_period_end),
                cancel_at_period_end: !!obj.cancel_at_period_end,
                canceled_at: obj.cancel_at_period_end ? new Date().toISOString() : null,
              });
              if (nextPlan && nextPlan !== previousPlan)
                await notifyBilling(userId, "plan_changed", nextPlan, event.id);
              break;
            }

            case "customer.subscription.deleted": {
              const userId = await resolveUserId(meta.user_id, obj.customer, obj.id);
              if (!userId) break;
              await applySubscription(userId, {
                plan: "free",
                status: "canceled",
                billing_cycle: null,
                cancel_at_period_end: false,
                ended_at: new Date().toISOString(),
                provider_subscription_id: null,
              });
              await notifyBilling(userId, "subscription_canceled", "free", event.id);
              break;
            }

            case "invoice.payment_succeeded":
            case "invoice.paid": {
              const userId = await resolveUserId(meta.user_id, obj.customer, obj.subscription);
              if (!userId) break;
              await recordTransaction({
                userId,
                provider: provider.name,
                providerPaymentId: obj.payment_intent ?? obj.id,
                providerInvoiceId: obj.id,
                amountCents: Number(obj.amount_paid ?? obj.amount_due ?? 0),
                currency: String(obj.currency ?? "eur").toUpperCase(),
                status: "succeeded",
                plan,
                cycle,
                description: obj.lines?.data?.[0]?.description ?? "Subscription payment",
                invoiceUrl: obj.hosted_invoice_url ?? null,
                occurredAt: iso(obj.created) ?? undefined,
              });
              await applySubscription(userId, { status: "active" });
              await notifyBilling(userId, "payment_succeeded", plan ?? "pro", event.id);
              break;
            }

            case "invoice.payment_failed": {
              const userId = await resolveUserId(meta.user_id, obj.customer, obj.subscription);
              if (!userId) break;
              await recordTransaction({
                userId,
                provider: provider.name,
                providerPaymentId: obj.payment_intent ?? obj.id,
                providerInvoiceId: obj.id,
                amountCents: Number(obj.amount_due ?? 0),
                currency: String(obj.currency ?? "eur").toUpperCase(),
                status: "failed",
                plan,
                cycle,
                description: "Failed subscription payment",
                failureReason: obj.last_finalization_error?.message ?? null,
                occurredAt: iso(obj.created) ?? undefined,
              });
              await applySubscription(userId, { status: "past_due" });
              await notifyBilling(userId, "payment_failed", plan ?? "pro", event.id);
              break;
            }

            case "customer.subscription.trial_will_end": {
              const userId = await resolveUserId(meta.user_id, obj.customer, obj.id);
              if (userId) await notifyBilling(userId, "subscription_expiring", plan ?? "pro", event.id);
              break;
            }

            default:
              await finish("ignored");
              return new Response("ok (ignored)");
          }

          await finish("processed");
          return new Response("ok");
        } catch (e) {
          console.error("[billing] webhook processing failed", e);
          await finish("failed", e instanceof Error ? e.message : "unknown");
          // 500 asks the provider to retry; the idempotency row is marked failed.
          return new Response("Processing error", { status: 500 });
        }
      },
    },
  },
});
