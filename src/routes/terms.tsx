import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  BRAND_NAME,
  LEGAL_ENTITY,
  LEGAL_EMAIL,
  LEGAL_JURISDICTION,
  LEGAL_UPDATED,
  MERCHANT_OF_RECORD,
  pageTitle,
} from "@/lib/brand";
import { PLANS, formatPrice } from "@/lib/plans";

const TITLE = pageTitle("Terms of Service");

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: `Terms of Service for ${BRAND_NAME}.` },
      { name: "robots", content: "index, follow" },
    ],
  }),
  component: TermsPage,
});

function TermsPage() {
  const pro = PLANS.pro.prices.find((p) => p.cycle === "monthly");
  const business = PLANS.business.prices.find((p) => p.cycle === "monthly");

  return (
    <LegalShell title="Terms of Service" updated={LEGAL_UPDATED}>
      <Section title="1. Who you are contracting with">
        <p>
          {BRAND_NAME} (“the Service”) is operated by {LEGAL_ENTITY}. By creating an account or
          using the Service you agree to these Terms. If you do not agree, do not use the Service.
        </p>
      </Section>

      <Section title="2. Your account">
        <p>
          You must provide an accurate email address and keep your credentials secure. You are
          responsible for activity carried out through your account. You must be at least 16 years
          old, or the minimum age of digital consent in your country, whichever is higher.
        </p>
        <p>
          One person, one account. Organization members each sign in with their own account;
          accounts must not be shared between people.
        </p>
      </Section>

      <Section title="3. Plans, prices and billing">
        <p>
          The Service is offered on a Free plan and on paid plans. Current prices are{" "}
          {pro ? `${formatPrice(pro.amount)}${pro.suffix}` : "—"} for Pro and{" "}
          {business ? `${formatPrice(business.amount)}${business.suffix}` : "—"} for Business,
          excluding any applicable tax. Prices shown on the pricing page at the time of purchase are
          the ones that apply.
        </p>
        <p>
          Paid plans renew automatically for the same period until cancelled. Subscriptions are
          billed in advance.
        </p>
        <p>
          <strong>Payment processing.</strong> Purchases are handled by {MERCHANT_OF_RECORD}, acting
          as merchant of record. Your payment relationship for the transaction, including invoicing
          and applicable sales tax or VAT, is with {MERCHANT_OF_RECORD}. We never receive or store
          your card details.
        </p>
      </Section>

      <Section title="4. Trials">
        <p>
          The Pro plan includes a 7-day free trial. You may cancel at any time before the end of the
          trial and you will not be charged. If you do not cancel, the subscription begins at the
          end of the trial at the price displayed when you signed up.
        </p>
      </Section>

      <Section title="5. Cancellation and refunds">
        <p>
          You may cancel at any time from your account. Cancellation takes effect at the end of the
          period you have already paid for — you keep access until then, after which the account
          returns to the Free plan. We do not delete your data on cancellation.
        </p>
        <p>
          Where you are a consumer in the European Union or the United Kingdom, you have a statutory
          right to withdraw within 14 days of purchase. By starting to use a paid plan immediately
          you ask us to begin the service during that period; you may still withdraw, and any refund
          may be reduced in proportion to the service already supplied. Refunds are processed by{" "}
          {MERCHANT_OF_RECORD} in accordance with their refund policy.
        </p>
      </Section>

      <Section title="6. Plan limits">
        <p>
          Each plan carries limits — the number of agendas, events per month, and members per
          organization — as described on the pricing page. These limits are enforced by the Service.
          If your subscription ends or is downgraded and your usage exceeds the limits of the new
          plan, we may restrict the creation of new items until your usage is within the limits
          again.
        </p>
      </Section>

      <Section title="7. Acceptable use">
        <p>You agree not to:</p>
        <ul>
          <li>use the Service to store or transmit unlawful content;</li>
          <li>attempt to gain access to accounts, data or systems that are not yours;</li>
          <li>
            probe, scan or test the vulnerability of the Service without our written permission;
          </li>
          <li>resell or provide the Service to third parties as your own product;</li>
          <li>place a load on the Service designed to degrade it for others.</li>
        </ul>
        <p>We may suspend an account that breaches this section.</p>
      </Section>

      <Section title="8. Your content">
        <p>
          You keep all rights to the content you put into the Service — events, tasks, financial
          entries and files. You grant us only the permission needed to host, process, back up and
          display that content so we can operate the Service for you. We do not sell your content,
          and we do not use it to train machine-learning models.
        </p>
      </Section>

      <Section title="9. Organizations">
        <p>
          Where an organization owner invites you, the organization administrator can see, manage
          and remove content created within that organization, and can revoke your access. Content
          created inside a shared agenda belongs to the organization, not to the individual member.
        </p>
      </Section>

      <Section title="10. Availability">
        <p>
          We work to keep the Service available but we do not guarantee uninterrupted operation. We
          may modify or discontinue features. Where a change materially reduces a paid feature, we
          will give notice by email before it takes effect.
        </p>
      </Section>

      <Section title="11. Liability">
        <p>
          The Service is provided “as is”. To the maximum extent permitted by law, our total
          liability arising out of or relating to the Service is limited to the amount you paid us
          in the twelve months before the event giving rise to the claim.
        </p>
        <p>
          Nothing in these Terms excludes liability that cannot be excluded by law, including
          liability for death or personal injury caused by negligence, or for fraud. If you are a
          consumer, your statutory rights are not affected.
        </p>
      </Section>

      <Section title="12. Termination">
        <p>
          You may stop using the Service and delete your account at any time. We may terminate or
          suspend an account for a serious or repeated breach of these Terms, with notice where
          reasonably possible.
        </p>
      </Section>

      <Section title="13. Changes to these Terms">
        <p>
          We may update these Terms. For material changes we will give at least 30 days’ notice by
          email or in the app before they take effect. Continuing to use the Service after that date
          means you accept the updated Terms.
        </p>
      </Section>

      <Section title="14. Governing law">
        <p>
          These Terms are governed by the law of {LEGAL_JURISDICTION}. If you are a consumer, you
          also benefit from any mandatory protections of the law of your country of residence, and
          you may bring proceedings in your local courts.
        </p>
      </Section>

      <Section title="15. Contact">
        <p>
          Questions about these Terms: <a href={`mailto:${LEGAL_EMAIL}`}>{LEGAL_EMAIL}</a>
        </p>
      </Section>
    </LegalShell>
  );
}

/* Coquille partagée avec la page Privacy — même en-tête, même mise en page. */
export function LegalShell({
  title,
  updated,
  children,
}: {
  title: string;
  updated: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-svh bg-background text-foreground">
      <header className="border-b border-border">
        <div className="mx-auto flex h-16 max-w-3xl items-center gap-3 px-4 sm:px-6">
          <Button asChild variant="ghost" size="icon" aria-label="Back to home">
            <Link to="/">
              <ArrowLeft className="size-4" />
            </Link>
          </Button>
          <Link to="/" className="flex items-center gap-2">
            <span className="grid size-7 place-items-center rounded-md bg-primary text-primary-foreground">
              <CalendarDays className="size-3.5" />
            </span>
            <span className="font-semibold">{BRAND_NAME}</span>
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">Last updated: {updated}</p>
        <div className="mt-10 space-y-8">{children}</div>

        <p className="mt-14 border-t border-border pt-6 text-sm text-muted-foreground">
          See also:{" "}
          <Link to="/terms" className="text-primary underline underline-offset-4">
            Terms of Service
          </Link>
          {" · "}
          <Link to="/privacy" className="text-primary underline underline-offset-4">
            Privacy Policy
          </Link>
        </p>
      </main>
    </div>
  );
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="mt-3 space-y-3 text-sm leading-relaxed text-muted-foreground [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-4 [&_li]:ml-4 [&_li]:list-disc [&_strong]:text-foreground [&_ul]:space-y-1.5">
        {children}
      </div>
    </section>
  );
}
