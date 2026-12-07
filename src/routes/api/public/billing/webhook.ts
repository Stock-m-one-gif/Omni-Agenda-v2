/**
 * Payment provider webhook — the source of truth for subscription state.
 *
 * Security: verify the provider signature before touching persistence.
 * Reliability: a database lease makes delivery idempotent while allowing
 * failed or abandoned (stale) deliveries to be retried safely.
 */
import { createFileRoute } from "@tanstack/react-router";
import type { BillingCycle, Plan, SubscriptionStatus } from "@/lib/plans";

const STATUS_MAP: Record<string, SubscriptionStatus> = {
  active: "active",
  trialing: "trialing",
  past_due: "past_due",
  // Stripe's terminal dunning state must not retain paid entitlements.
  unpaid: "expired",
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
        const { getBillingProvider, stripePricePlan } = await import("@/lib/billing/provider.server");
        const provider = getBillingProvider();

        const event = provider.verifyWebhook(rawBody, request.headers);
        if (!event) return new Response("Invalid signature", { status: 401 });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

        // Atomic claim: new events are inserted; failed events and stale leases
        // can be reclaimed. A concurrent delivery cannot process the same event.
        const { data: claimed, error: claimError } = await supabaseAdmin.rpc(
          "claim_billing_webhook_event",
          {
            _provider: provider.name,
            _event_id: event.id,
            _event_type: event.type,
            _payload: event.raw as never,
          },
        );

        if (claimError) {
          console.error("[billing] webhook claim failed", claimError.message);
          return new Response("Storage error", { status: 500 });
        }

        if (claimed !== true) {
          const { data: existing, error: lookupError } = await supabaseAdmin
            .from("billing_webhook_events")
            .select("status")
            .eq("provider", provider.name)
            .eq("event_id", event.id)
            .maybeSingle();

          if (lookupError) {
            console.error("[billing] webhook status lookup failed", lookupError.message);
            return new Response("Storage error", { status: 500 });
          }
          if (existing?.status === "processed" || existing?.status === "ignored") {
            return new Response("ok (duplicate)");
          }
          // A fresh delivery is currently being processed. A non-2xx response
          // asks Stripe to retry if the active worker subsequently crashes.
          return new Response("Event is already being processed", { status: 503 });
        }

        const finish = async (status: "processed" | "ignored" | "failed", error?: string) => {
          const { error: finishError } = await supabaseAdmin
            .from("billing_webhook_events")
            .update({
              status,
              error: error ?? null,
              processed_at: status === "failed" ? null : new Date().toISOString(),
              locked_at: null,
            })
            .eq("provider", provider.name)
            .eq("event_id", event.id);
          if (finishError) throw new Error(`Could not finalize webhook event: ${finishError.message}`);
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
            case "checkout.session.completed":
            case "customer.subscription.created":
            case "customer.subscription.updated": {
              // Events can arrive out of order. Read the latest subscription from Stripe,
              // not a possibly stale event snapshot or stale mutable plan metadata.
              const subscriptionId = event.type === "checkout.session.completed" ? obj.subscription : obj.id;
              if (typeof subscriptionId !== "string") break;
              const sub = await provider.readSubscription(subscriptionId) as any;
              const userId = await resolveUserId(sub.metadata?.user_id, sub.customer, sub.id);
              if (!userId) throw new Error("Subscription owner could not be resolved");
              const { data: current, error: currentError } = await supabaseAdmin
                .from("subscriptions").select("provider_subscription_id")
                .eq("user_id", userId).maybeSingle();
              if (currentError) throw currentError;
              if (current?.provider_subscription_id && current.provider_subscription_id !== sub.id)
                throw new Error("Conflicting Stripe subscription for account");

              const status = STATUS_MAP[sub.status as string] ?? "expired";
              const item = sub.items?.data?.[0];
              const priced = sub.items?.data?.length === 1 ? stripePricePlan(item?.price?.id) : null;
              if (!priced) throw new Error("Unexpected Stripe subscription price or items");
              const quantity = item?.quantity;
              if (!Number.isInteger(quantity) || quantity < 1 || (priced.plan === "pro" && quantity !== 1))
                throw new Error("Unexpected Stripe subscription quantity");
              const nextPlan = priced.plan;
              const terminal = status === "canceled" || status === "expired";
              const { previousPlan } = await applySubscription(userId, {
                plan: terminal ? "free" : nextPlan,
                status,
                billing_cycle: terminal ? null : priced.cycle,
                seats: terminal ? 1 : quantity,
                provider: provider.name,
                provider_customer_id: sub.customer ?? null,
                provider_subscription_id: sub.status === "canceled" || sub.status === "incomplete_expired" ? null : sub.id,
                current_period_start: iso(item.current_period_start ?? sub.current_period_start),
                current_period_end: iso(item.current_period_end ?? sub.current_period_end),
                cancel_at_period_end: !!sub.cancel_at_period_end,
                canceled_at: sub.cancel_at_period_end ? new Date().toISOString() : null,
              });
              if (!terminal && nextPlan !== previousPlan && (status === "active" || status === "trialing"))
                await notifyBilling(userId, "plan_changed", nextPlan, event.id);
              break;
            }

            case "customer.subscription.deleted": {
              const userId = await resolveUserId(meta.user_id, obj.customer, obj.id);
              if (!userId) break;
              const { data: current, error: currentError } = await supabaseAdmin
                .from("subscriptions").select("provider_subscription_id")
                .eq("user_id", userId).maybeSingle();
              if (currentError) throw currentError;
              if (current?.provider_subscription_id !== obj.id) break;
              await applySubscription(userId, {
                plan: "free",
                seats: 1,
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
          try {
            await finish("failed", e instanceof Error ? e.message : "unknown");
          } catch (finishError) {
            console.error("[billing] webhook failure state could not be saved", finishError);
          }
          // A failed event is reclaimable by the next provider delivery.
          return new Response("Processing error", { status: 500 });
        }
      },
    },
  },
});
