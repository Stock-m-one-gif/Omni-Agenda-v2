import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  BarChart3,
  CalendarDays,
  Check,
  ChevronDown,
  ListChecks,
  Menu,
  Shield,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { PLANS, formatPrice } from "@/lib/plans";
import { BRAND_NAME, BRAND_TAGLINE, pageTitle } from "@/lib/brand";
import { cn } from "@/lib/utils";

const TITLE = pageTitle();
const DESC = `${BRAND_NAME} — ${BRAND_TAGLINE}`;

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESC },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESC },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: TITLE },
      { name: "twitter:description", content: DESC },
    ],
  }),
  component: LandingPage,
});

/**
 * Page d'accueil publique.
 *
 * Avant elle, ouvrir le site menait droit à l'écran de connexion : un visiteur
 * ne pouvait pas savoir ce qu'on vend avant de créer un compte.
 *
 * RÈGLE DE CONTENU : tout ce qui est affirmé ici est vérifiable dans le code.
 * Les prix, quotas et limites viennent de `src/lib/plans.ts` — ils ne sont pas
 * recopiés à la main, pour qu'une hausse de tarif ne puisse pas laisser une
 * promesse périmée sur la page. Aucune intégration (Google Calendar, Slack,
 * SSO…) n'est mentionnée tant qu'elle n'existe pas : vendre une fonctionnalité
 * absente est un motif de remboursement, et de suspension chez un revendeur.
 */
function LandingPage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  // Un visiteur déjà connecté ne doit pas se voir proposer « Sign up ».
  useEffect(() => {
    let alive = true;
    supabase.auth.getUser().then(({ data }) => {
      if (alive) setSignedIn(!!data.user);
    });
    return () => {
      alive = false;
    };
  }, []);

  const pro = PLANS.pro;
  const business = PLANS.business;
  const free = PLANS.free;

  const priceOf = (p: typeof pro, cycle: "monthly" | "yearly") =>
    p.prices.find((x) => x.cycle === cycle);

  return (
    <div className="min-h-svh bg-background text-foreground">
      {/* ---------------------------------------------------------------- nav */}
      <header className="sticky top-0 z-50 border-b border-border bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2">
            <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
              <CalendarDays className="size-4" />
            </span>
            <span className="text-lg font-semibold tracking-tight">{BRAND_NAME}</span>
          </Link>

          <nav className="ml-6 hidden items-center gap-6 md:flex">
            <a
              href="#features"
              className="text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              Features
            </a>
            <a
              href="#pricing"
              className="text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              Pricing
            </a>
            <a
              href="#faq"
              className="text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              FAQ
            </a>
          </nav>

          <div className="ml-auto hidden items-center gap-2 md:flex">
            {signedIn ? (
              <Button asChild size="sm" className="gap-1.5">
                <Link to="/app">
                  Open the app <ArrowRight className="size-4" />
                </Link>
              </Button>
            ) : (
              <>
                <Button asChild variant="ghost" size="sm">
                  <Link to="/auth">Sign in</Link>
                </Button>
                <Button asChild size="sm">
                  <Link to="/auth">Create free account</Link>
                </Button>
              </>
            )}
          </div>

          <button
            type="button"
            className="ml-auto md:hidden"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            onClick={() => setMenuOpen((v) => !v)}
          >
            {menuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>

        {menuOpen && (
          <div className="space-y-1 border-t border-border px-4 py-3 md:hidden">
            <a
              href="#features"
              onClick={() => setMenuOpen(false)}
              className="block py-2 text-sm text-muted-foreground"
            >
              Features
            </a>
            <a
              href="#pricing"
              onClick={() => setMenuOpen(false)}
              className="block py-2 text-sm text-muted-foreground"
            >
              Pricing
            </a>
            <a
              href="#faq"
              onClick={() => setMenuOpen(false)}
              className="block py-2 text-sm text-muted-foreground"
            >
              FAQ
            </a>
            <div className="flex gap-2 pt-2">
              {signedIn ? (
                <Button asChild size="sm" className="flex-1">
                  <Link to="/app">Open the app</Link>
                </Button>
              ) : (
                <>
                  <Button asChild variant="outline" size="sm" className="flex-1">
                    <Link to="/auth">Sign in</Link>
                  </Button>
                  <Button asChild size="sm" className="flex-1">
                    <Link to="/auth">Sign up</Link>
                  </Button>
                </>
              )}
            </div>
          </div>
        )}
      </header>

      {/* -------------------------------------------------------------- hero */}
      <section className="mx-auto max-w-6xl px-4 pb-16 pt-16 sm:px-6 sm:pt-24">
        <div className="mx-auto max-w-3xl text-center">
          <p className="inline-flex items-center gap-2 rounded-full border border-border bg-muted/50 px-3 py-1 text-xs font-medium text-muted-foreground">
            <Wallet className="size-3.5" />
            Your schedule and your money, in one place
          </p>

          <h1 className="mt-6 text-4xl font-semibold tracking-tight sm:text-5xl md:text-6xl">
            The agenda that also
            <span className="text-primary"> counts what it costs</span>
          </h1>

          <p className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-muted-foreground">
            Most calendars tell you what happens next. {BRAND_NAME} also tracks the revenue,
            expenses and purchases attached to it — then shows your team who is doing what, and how
            much of it got done.
          </p>

          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Button asChild size="lg" className="gap-2">
              <Link to="/auth">
                Start free <ArrowRight className="size-4" />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <a href="#features">See what it does</a>
            </Button>
          </div>

          {/* Ce qui est promis ici est exactement ce que le plan FREE accorde. */}
          <p className="mt-4 text-sm text-muted-foreground">
            Free plan, no card required · {free.limits.agendas} agendas and{" "}
            {free.limits.eventsPerMonth} events a month, for as long as you like
          </p>
        </div>
      </section>

      {/* ----------------------------------------------------------- problème */}
      <section className="border-y border-border bg-muted/30">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 md:grid-cols-2 md:items-center">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              A meeting is never just a meeting
            </h2>
            <div className="mt-5 space-y-3 text-muted-foreground">
              <p className="flex gap-3">
                <X className="mt-0.5 size-5 shrink-0 text-destructive" />
                <span>
                  The calendar is in one app, the invoice in a spreadsheet, the task in a third
                  tool.
                </span>
              </p>
              <p className="flex gap-3">
                <X className="mt-0.5 size-5 shrink-0 text-destructive" />
                <span>
                  Nobody can answer “what did this client actually cost us in time and money?”
                </span>
              </p>
              <p className="flex gap-3">
                <X className="mt-0.5 size-5 shrink-0 text-destructive" />
                <span>Team work gets assigned in a chat thread and forgotten by Friday.</span>
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-card p-6">
            <h3 className="text-lg font-semibold">{BRAND_NAME} keeps them together</h3>
            <ul className="mt-4 space-y-3 text-sm">
              {[
                [
                  "Events and money on the same agenda",
                  "Log revenue, expenses, purchases and transfers where the event lives.",
                ],
                [
                  "Tasks assigned to real people",
                  "Assign, track and complete — the numbers follow automatically.",
                ],
                [
                  "Analytics built from that work",
                  "Completion rate per person, workload over time, overdue at a glance.",
                ],
                ["An audit trail you can hand over", "Who did what, to whom, and when."],
              ].map(([t, d]) => (
                <li key={t} className="flex gap-3">
                  <Check className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span>
                    <strong className="font-medium text-foreground">{t}</strong>
                    <span className="block text-muted-foreground">{d}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------- features */}
      <section id="features" className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <div className="mx-auto max-w-2xl text-center">
          <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            Built for one person, ready for a team
          </h2>
          <p className="mt-3 text-muted-foreground">
            Start on your own. Add the team when you need it — nothing to migrate.
          </p>
        </div>

        <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {[
            {
              icon: <CalendarDays className="size-5" />,
              title: "Multiple agendas",
              desc: "Separate work, clients and projects — plus a Global Agenda that shows everything at once. Month, week, day and list views.",
            },
            {
              icon: <Wallet className="size-5" />,
              title: "Money on the calendar",
              desc: "Revenue, expenses, purchases and transfers recorded against the day they happen. No second spreadsheet.",
            },
            {
              icon: <ListChecks className="size-5" />,
              title: "Tasks and assignment",
              desc: "Create a task, give it to someone, follow it to done. Priorities, due dates and overdue tracking included.",
            },
            {
              icon: <BarChart3 className="size-5" />,
              title: "Analytics that mean something",
              desc: "Per-member completion rates, created-vs-completed over time, and CSV export — computed from real assignments.",
            },
            {
              icon: <Users className="size-5" />,
              title: "Teams and roles",
              desc: "Organizations with owner, admin, manager and member roles. Managers run the work; admins run the people.",
            },
            {
              icon: <Shield className="size-5" />,
              title: "Permissions per agenda",
              desc: "Grant access agenda by agenda. The app shows you the effective access of any member — read from the database, not a static table.",
            },
          ].map((f) => (
            <div key={f.title} className="rounded-2xl border border-border bg-card p-6">
              <span className="grid size-10 place-items-center rounded-lg bg-primary/10 text-primary">
                {f.icon}
              </span>
              <h3 className="mt-4 font-semibold">{f.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ----------------------------------------------------------- pricing */}
      <section id="pricing" className="border-y border-border bg-muted/30">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">Simple pricing</h2>
            <p className="mt-3 text-muted-foreground">
              Start free. Upgrade when the limits get in your way.
            </p>
          </div>

          <div className="mx-auto mt-12 grid max-w-5xl gap-6 md:grid-cols-3">
            {[free, pro, business].map((plan) => {
              const monthly = priceOf(plan, "monthly");
              const yearly = priceOf(plan, "yearly");
              const featured = plan.id === "pro";
              return (
                <div
                  key={plan.id}
                  className={cn(
                    "flex flex-col rounded-2xl border p-6",
                    featured
                      ? "border-primary bg-card shadow-lg ring-1 ring-primary"
                      : "border-border bg-card",
                  )}
                >
                  {featured && (
                    <span className="mb-3 self-start rounded-full bg-primary px-2.5 py-0.5 text-xs font-medium text-primary-foreground">
                      Most popular
                    </span>
                  )}
                  <h3 className="font-semibold">{plan.name}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{plan.tagline}</p>

                  <div className="mt-5 flex items-baseline gap-1">
                    <span className="text-3xl font-semibold">
                      {monthly ? formatPrice(monthly.amount) : "—"}
                    </span>
                    <span className="text-sm text-muted-foreground">{monthly?.suffix}</span>
                  </div>
                  {yearly && yearly.amount > 0 && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      or {formatPrice(yearly.amount)}
                      {yearly.suffix} — {yearly.note}
                    </p>
                  )}

                  <ul className="mt-6 flex-1 space-y-2.5 text-sm">
                    {plan.highlights.map((h) => (
                      <li key={h} className="flex gap-2.5">
                        <Check className="mt-0.5 size-4 shrink-0 text-primary" />
                        <span className="text-muted-foreground">{h}</span>
                      </li>
                    ))}
                  </ul>

                  {/* La limite de sièges est affichée : elle est réelle et appliquée
                      en base. La cacher créerait une déception au 26e membre. */}
                  {plan.limits.maxTeamMembers > 1 && (
                    <p className="mt-4 text-xs text-muted-foreground">
                      Up to {plan.limits.maxTeamMembers} members per organization.
                    </p>
                  )}

                  <Button
                    asChild
                    className="mt-6 w-full"
                    variant={featured ? "default" : "outline"}
                  >
                    <Link to="/auth">{plan.cta}</Link>
                  </Button>
                </div>
              );
            })}
          </div>

          <p className="mt-8 text-center text-sm text-muted-foreground">
            Full comparison on the{" "}
            <Link to="/pricing" className="text-primary underline underline-offset-4">
              pricing page
            </Link>
            .
          </p>
        </div>
      </section>

      {/* ---------------------------------------------------------- security */}
      <section className="mx-auto max-w-4xl px-4 py-20 text-center sm:px-6">
        <Shield className="mx-auto size-10 text-primary" />
        <h2 className="mt-5 text-2xl font-semibold tracking-tight sm:text-3xl">
          Your data stays yours
        </h2>
        <p className="mx-auto mt-4 max-w-2xl text-muted-foreground">
          Every table in the database is protected by row-level security, so a query can only ever
          return the rows your account is entitled to. Access is checked in the database itself —
          not only in the interface.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-muted-foreground">
          {[
            "Row-level security on every table",
            "Encrypted in transit (HTTPS)",
            "Organization activity log",
            "Export your data at any time",
          ].map((s) => (
            <span key={s} className="inline-flex items-center gap-2">
              <Check className="size-4 text-primary" /> {s}
            </span>
          ))}
        </div>
      </section>

      {/* --------------------------------------------------------------- faq */}
      <section id="faq" className="border-t border-border bg-muted/30">
        <div className="mx-auto max-w-3xl px-4 py-20 sm:px-6">
          <h2 className="text-center text-2xl font-semibold tracking-tight sm:text-3xl">
            Questions
          </h2>

          <div className="mt-10 space-y-3">
            {[
              {
                q: "Is the free plan really free?",
                a: `Yes. ${free.limits.agendas} agendas, ${free.limits.eventsPerMonth} events a month, tasks and reminders — with no card and no time limit. You only pay if you outgrow it.`,
              },
              {
                q: "What happens when I cancel?",
                a: "You keep full access until the end of the period you already paid for. After that the account returns to the Free plan. Your data is not deleted.",
              },
              {
                q: "How many people can join a Business organization?",
                a: `Up to ${business.limits.maxTeamMembers} members. The limit is enforced by the database, so the count you see is the real one.`,
              },
              {
                q: "Can I see exactly what a team member has access to?",
                a: "Yes. The Permissions tab shows the effective access of any member on any shared agenda, and where each right comes from — their role, their team, or a grant you gave them.",
              },
              {
                q: "Is there a trial for the paid plans?",
                a: "Pro includes a 7-day free trial, cancellable at any time.",
              },
              {
                q: "Which languages does it support?",
                a: "The interface is in English today. More languages are planned.",
              },
            ].map((f, i) => (
              <div key={f.q} className="rounded-xl border border-border bg-card">
                <button
                  type="button"
                  className="flex w-full items-center gap-3 px-5 py-4 text-left"
                  onClick={() => setOpenFaq(openFaq === i ? null : i)}
                  aria-expanded={openFaq === i}
                >
                  <span className="flex-1 font-medium">{f.q}</span>
                  <ChevronDown
                    className={cn(
                      "size-4 shrink-0 text-muted-foreground transition-transform",
                      openFaq === i && "rotate-180",
                    )}
                  />
                </button>
                {openFaq === i && (
                  <p className="px-5 pb-4 text-sm leading-relaxed text-muted-foreground">{f.a}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* --------------------------------------------------------------- cta */}
      <section className="mx-auto max-w-4xl px-4 py-20 sm:px-6">
        <div className="rounded-3xl border border-border bg-card p-10 text-center sm:p-14">
          <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            Put your schedule and your numbers in the same place
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-muted-foreground">
            Create an account in under a minute. Bring the team when you are ready.
          </p>
          <Button asChild size="lg" className="mt-8 gap-2">
            <Link to="/auth">
              Start free <ArrowRight className="size-4" />
            </Link>
          </Button>
        </div>
      </section>

      {/* ------------------------------------------------------------ footer */}
      <footer className="border-t border-border">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
                <CalendarDays className="size-4" />
              </span>
              <span className="font-semibold">{BRAND_NAME}</span>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">{BRAND_TAGLINE}</p>
          </div>

          <div>
            <h3 className="text-sm font-semibold">Product</h3>
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              <li>
                <a href="#features" className="hover:text-foreground">
                  Features
                </a>
              </li>
              <li>
                <Link to="/pricing" className="hover:text-foreground">
                  Pricing
                </Link>
              </li>
              <li>
                <a href="#faq" className="hover:text-foreground">
                  FAQ
                </a>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-sm font-semibold">Legal</h3>
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              <li>
                <Link to="/terms" className="hover:text-foreground">
                  Terms of Service
                </Link>
              </li>
              <li>
                <Link to="/privacy" className="hover:text-foreground">
                  Privacy Policy
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-sm font-semibold">Account</h3>
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              <li>
                <Link to="/auth" className="hover:text-foreground">
                  Sign in
                </Link>
              </li>
              <li>
                <Link to="/auth" className="hover:text-foreground">
                  Create an account
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="border-t border-border px-4 py-6 text-center text-sm text-muted-foreground">
          © {new Date().getFullYear()} {BRAND_NAME}. All rights reserved.
        </div>
      </footer>
    </div>
  );
}
