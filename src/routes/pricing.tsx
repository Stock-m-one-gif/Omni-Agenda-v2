import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Fragment, useState } from "react";
import { ArrowLeft, Check, Loader2, Minus, Sparkles } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { changePlan, setCancelAtPeriodEnd } from "@/lib/billing.functions";
import { useSubscription } from "@/lib/subscription";
import { planRank } from "@/lib/plans";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  COMPARISON, PLANS, PLAN_ORDER, formatPrice, type BillingCycle, type Plan,
} from "@/lib/plans";

const TITLE = "Pricing — Omni Agenda";
const DESC =
  "Compare Omni Agenda Free, Pro and Business plans: unlimited agendas, advanced analytics, exports, reminders and team collaboration.";

export const Route = createFileRoute("/pricing")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESC },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESC },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://nsmafr.lovable.app/pricing" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [{ rel: "canonical", href: "https://nsmafr.lovable.app/pricing" }],
  }),
  component: PricingPage,
});

function PricingPage() {
  const [selectedCycle, setCycle] = useState<BillingCycle | null>(null);
  const [selectedSeats, setSelectedSeats] = useState<number | null>(null);
  const [pending, setPending] = useState<Plan | null>(null);
  const navigate = useNavigate();
  const startCheckout = useServerFn(changePlan);
  const toggleCancel = useServerFn(setCancelAtPeriodEnd);
  const { plan: currentPlan, subscription, isTrialing, refetch } = useSubscription();

  const cycle = selectedCycle ?? subscription?.billing_cycle ?? "monthly";
  const businessSeats = selectedSeats ?? (currentPlan === "business" ? subscription?.seats ?? 1 : 1);

  /** Sends a signed-in user to hosted checkout; others sign in first. */
  const handleUpgrade = async (id: Exclude<Plan, "free">) => {
    setPending(id);
    try {
      const { data } = await supabase.auth.getUser();
      if (!data.user) {
        navigate({ to: "/auth", search: { redirect: "/pricing" } as never });
        return;
      }
      const res = await startCheckout({
        data: { plan: id, cycle, origin: window.location.origin, seats: id === "business" ? businessSeats : 1 },
      });
      if (res.ok && res.url) {
        window.location.href = res.url;
        return;
      }
      if (res.ok) {
        toast.success("Your plan change is being confirmed — it will update in a moment.");
        await refetch();
        return;
      }
      toast.info(
        res.code === "PROVIDER_NOT_CONFIGURED"
          ? "Online payments are not switched on yet. You can start the free 7-day trial from your profile."
          : res.code === "SEATS_IN_USE"
            ? "Remove active or pending memberships before reducing your paid seat count."
            : res.code === "PORTAL_NOT_CONFIGURED"
            ? "Subscription management is not configured yet. Contact support."
            : "Checkout is unavailable right now. Please try again in a moment.",
      );
    } catch {
      toast.error("Checkout could not be started. Please try again.");
    } finally {
      setPending(null);
    }
  };

  /** Moving back to Free keeps access until the paid period ends. */
  const handleDowngradeToFree = async () => {
    setPending("free");
    try {
      const res = await toggleCancel({ data: { cancel: true } });
      if (res.ok) {
        toast.success("Your plan will move to Free at the end of the current period.");
        await refetch();
      } else {
        toast.error("We could not schedule the change. Please try again.");
      }
    } catch {
      toast.error("We could not schedule the change. Please try again.");
    } finally {
      setPending(null);
    }
  };

  const priceFor = (plan: Plan) => {
    const p = PLANS[plan].prices;
    return p.find((x) => x.cycle === cycle) ?? p[0];
  };

  return (
    <div className="min-h-screen bg-gradient-subtle">
      <header className="border-b bg-card/60 backdrop-blur-sm">
        <div className="max-w-6xl mx-auto flex items-center justify-between px-4 sm:px-6 h-16">
          <Link to="/" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors">
            <ArrowLeft className="h-4 w-4" /> Back to agenda
          </Link>
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
            <Sparkles className="h-4 w-4 text-primary" /> Omni Agenda
          </span>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-12 space-y-12 animate-fade-in">
        <section className="text-center space-y-4">
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight">
            Plans that grow with your agenda
          </h1>
          <p className="text-muted-foreground max-w-2xl mx-auto">
            Start free. Upgrade when you need unlimited agendas, advanced analytics or your whole team.
          </p>
          <div className="inline-flex items-center rounded-full border bg-card p-1">
            {(["monthly", "yearly"] as BillingCycle[]).map((c) => (
              <button
                key={c}
                onClick={() => setCycle(c)}
                className={cn(
                  "rounded-full px-4 py-1.5 text-sm capitalize transition-all",
                  cycle === c ? "bg-gradient-primary text-primary-foreground shadow-soft" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {c}
                {c === "yearly" && <span className="ml-1.5 text-[10px] uppercase tracking-wide">Best value</span>}
              </button>
            ))}
          </div>
        </section>

        <section className="grid gap-6 md:grid-cols-3">
          {PLAN_ORDER.map((id) => {
            const plan = PLANS[id];
            const price = priceFor(id);
            const featured = id === "pro";
            return (
              <div
                key={id}
                className={cn(
                  "relative flex flex-col rounded-2xl border bg-card p-6 shadow-soft",
                  featured && "border-primary/50 shadow-elegant md:-mt-2",
                  id === currentPlan && "ring-2 ring-primary/40",
                )}
              >
                {featured && (
                  <span className="absolute -top-3 left-6 rounded-full bg-gradient-primary px-3 py-1 text-[11px] font-semibold text-primary-foreground">
                    Most popular
                  </span>
                )}
                <h2 className="text-lg font-semibold">{plan.name}</h2>
                <p className="text-sm text-muted-foreground">{plan.tagline}</p>
                <div className="mt-4 flex items-baseline gap-1">
                  <span className="text-3xl font-semibold tabular-nums">{formatPrice(price.amount)}</span>
                  <span className="text-sm text-muted-foreground">{price.suffix}</span>
                </div>
                {price.note && <p className="text-xs text-success mt-1">{price.note}</p>}
                {id === "business" && (
                  <div className="mt-4 space-y-1">
                    <label htmlFor="business-seats" className="text-sm font-medium">Number of seats (including you)</label>
                    <select id="business-seats" value={businessSeats} onChange={(e) => setSelectedSeats(Number(e.target.value))}
                      className="w-full rounded-md border bg-background px-3 py-2 text-sm" disabled={pending !== null}>
                      {Array.from({ length: PLANS.business.limits.maxTeamMembers }, (_, index) => index + 1).map((n) => (
                        <option key={n} value={n}>{n} {n === 1 ? "seat" : "seats"}</option>
                      ))}
                    </select>
                    <p className="text-sm font-medium">{formatPrice(price.amount * businessSeats)} / {cycle === "monthly" ? "month" : "year"} total</p>
                    <p className="text-xs text-muted-foreground">Review taxes and any prorated charges securely with Stripe before confirming. Invitations reserve paid seats.</p>
                  </div>
                )}
                <ul className="mt-5 space-y-2 flex-1">
                  {plan.highlights.map((h) => (
                    <li key={h} className="flex items-start gap-2 text-sm">
                      <Check className="h-4 w-4 text-success shrink-0 mt-0.5" />
                      <span className="text-muted-foreground">{h}</span>
                    </li>
                  ))}
                </ul>
                {(() => {
                  const isCurrent = id === currentPlan;
                  const isDowngrade = planRank(id) < planRank(currentPlan);
                  const canChangeSeats = isCurrent && id === "business" && (businessSeats !== subscription?.seats || cycle !== subscription?.billing_cycle);
                  const label = isCurrent
                    ? canChangeSeats ? "Review seat or billing change" : "Your current plan"
                    : id === "free"
                      ? "Switch to Free"
                      : isDowngrade
                        ? `Downgrade to ${plan.name}`
                        : `Upgrade to ${plan.name}`;
                  return (
                    <>
                      <Button
                        className={cn("mt-6 w-full", featured && !isCurrent && "bg-gradient-primary text-primary-foreground")}
                        variant={isCurrent ? "secondary" : featured ? "default" : "outline"}
                        disabled={(isCurrent && !canChangeSeats) || pending !== null}
                        onClick={() =>
                          id === "free"
                            ? handleDowngradeToFree()
                            : handleUpgrade(id as Exclude<Plan, "free">)
                        }
                      >
                        {pending === id && <Loader2 className="h-4 w-4 animate-spin" />}
                        {label}
                      </Button>
                      {isCurrent ? (
                        <p className="text-[11px] text-muted-foreground text-center mt-2">
                          {isTrialing
                            ? "Free trial in progress"
                            : subscription?.status && subscription.status !== "active"
                              ? `Status: ${subscription.status.replace(/_/g, " ")}`
                              : subscription?.current_period_end
                                ? `${subscription.cancel_at_period_end ? "Ends" : "Renews"} on ${new Date(subscription.current_period_end).toLocaleDateString()}`
                                : "Active"}
                        </p>
                      ) : (
                        <p className="text-[11px] text-muted-foreground text-center mt-2">
                          {id === "free"
                            ? "You keep your current features until the period ends."
                            : "Cancel any time — your plan stays active until the period ends."}
                        </p>
                      )}
                    </>
                  );
                })()}
              </div>
            );
          })}
        </section>

        <section className="space-y-4">
          <h2 className="text-xl font-semibold">Compare all features</h2>
          <div className="overflow-x-auto rounded-2xl border bg-card">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/40">
                  <th className="text-left font-medium px-4 py-3 w-[40%]">Feature</th>
                  {PLAN_ORDER.map((p) => (
                    <th key={p} className="text-center font-medium px-4 py-3">{PLANS[p].name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {COMPARISON.map((sec) => (
                  <Fragment key={sec.section}>
                    <tr className="bg-muted/20">
                      <td colSpan={4} className="px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {sec.section}
                      </td>
                    </tr>
                    {sec.rows.map((row) => (
                      <tr key={sec.section + row.label} className="border-t">
                        <td className="px-4 py-2.5">{row.label}</td>
                        {([row.free, row.pro, row.business] as const).map((v, i) => (
                          <td key={i} className="px-4 py-2.5 text-center">
                            <Cell value={v} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}

function Cell({ value }: { value: string | boolean }) {
  if (value === true) return <Check className="h-4 w-4 text-success mx-auto" />;
  if (value === false) return <Minus className="h-4 w-4 text-muted-foreground/50 mx-auto" />;
  return <span className="text-muted-foreground">{value}</span>;
}
