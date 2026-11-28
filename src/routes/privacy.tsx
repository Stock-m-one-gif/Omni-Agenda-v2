import { createFileRoute } from "@tanstack/react-router";
import { LegalShell, Section } from "./terms";
import {
  BRAND_NAME,
  DATA_REGION,
  LEGAL_EMAIL,
  LEGAL_ENTITY,
  LEGAL_JURISDICTION,
  LEGAL_UPDATED,
  MERCHANT_OF_RECORD,
  pageTitle,
} from "@/lib/brand";

const TITLE = pageTitle("Privacy Policy");

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: `How ${BRAND_NAME} handles your personal data.` },
      { name: "robots", content: "index, follow" },
    ],
  }),
  component: PrivacyPage,
});

/**
 * Politique de confidentialité.
 *
 * Le contenu décrit ce que la base stocke RÉELLEMENT (tables `profiles`,
 * `events`, `agendas`, `organization_members`, `organization_activity_logs`,
 * `subscriptions`, `notifications`) et les sous-traitants réellement employés.
 * Annoncer une collecte inexistante — ou omettre une collecte réelle — est
 * précisément ce qui rend une politique inutilisable en cas de contrôle.
 */
function PrivacyPage() {
  return (
    <LegalShell title="Privacy Policy" updated={LEGAL_UPDATED}>
      <Section title="1. Who is responsible for your data">
        <p>
          {LEGAL_ENTITY} is the data controller for the personal data processed through {BRAND_NAME}
          . You can reach us at <a href={`mailto:${LEGAL_EMAIL}`}>{LEGAL_EMAIL}</a>.
        </p>
      </Section>

      <Section title="2. What we collect">
        <p>We collect only what the Service needs to work.</p>
        <p>
          <strong>Account data</strong> — your email address, a hashed password (or your identity
          provider’s token), your display name and time zone, and the dates your account was created
          and last updated.
        </p>
        <p>
          <strong>Content you create</strong> — agendas, events, tasks, reminders and the financial
          entries you record (revenue, expenses, purchases, transfers), including their amounts,
          dates and descriptions.
        </p>
        <p>
          <strong>Organization data</strong> — if you create or join an organization: its name, your
          role, your team memberships and the permissions granted to you.
        </p>
        <p>
          <strong>Activity records</strong> — inside an organization we log administrative actions
          (member invited, member removed, task assigned, agenda shared, ownership transferred) with
          the author, the target and the time. This gives organization administrators an audit
          trail.
        </p>
        <p>
          <strong>Subscription data</strong> — your plan, its status and period dates, and an
          identifier supplied by our payment provider.{" "}
          <strong>We never receive or store your card number.</strong>
        </p>
        <p>
          <strong>Technical data</strong> — data needed to keep the Service secure and running, such
          as authentication events and server error logs.
        </p>
      </Section>

      <Section title="3. What we do not do">
        <ul>
          <li>We do not sell your personal data.</li>
          <li>We do not use your content to train machine-learning models.</li>
          <li>We do not run advertising or advertising trackers.</li>
          <li>We do not build profiles about you for third parties.</li>
        </ul>
      </Section>

      <Section title="4. Why we process it, and on what legal basis">
        <p>
          <strong>To provide the Service</strong> — performance of our contract with you. This
          covers your account, your content and your organization memberships.
        </p>
        <p>
          <strong>To take payment</strong> — performance of the contract, and compliance with our
          accounting obligations.
        </p>
        <p>
          <strong>To send service messages</strong> — reminders you asked for, invitations, and
          notices about your subscription. Performance of the contract.
        </p>
        <p>
          <strong>To keep the Service secure</strong> — our legitimate interest in preventing abuse,
          fraud and unauthorised access.
        </p>
        <p>
          Where we ask for consent — for example browser notifications — you can withdraw it at any
          time in your settings or in your browser.
        </p>
      </Section>

      <Section title="5. Who else is involved">
        <p>
          We use a small number of processors. Each one is bound by contract to process data only on
          our instructions.
        </p>
        <p>
          <strong>Supabase</strong> — database, authentication and file storage. Hosting region:{" "}
          {DATA_REGION}.
        </p>
        <p>
          <strong>{MERCHANT_OF_RECORD}</strong> — payment processing, as merchant of record. They
          receive your billing details directly and act as an independent controller for those
          transactions; their own privacy policy applies to that processing.
        </p>
        <p>
          Where data is transferred outside the European Economic Area, the transfer is covered by
          an adequacy decision or by Standard Contractual Clauses.
        </p>
      </Section>

      <Section title="6. Sharing inside an organization">
        <p>
          If you belong to an organization, its owner and administrators can see the content you
          create in shared agendas, the tasks assigned to you, and your entries in the organization
          activity log. They can also remove your access. Your personal agendas — those outside the
          organization — remain private to you.
        </p>
      </Section>

      <Section title="7. How long we keep it">
        <p>
          <strong>Your account and content</strong> — for as long as your account exists.
        </p>
        <p>
          <strong>After deletion</strong> — your content is deleted with your account. Backups are
          overwritten on their normal cycle, within 30 days.
        </p>
        <p>
          <strong>Organization activity logs</strong> — retained so administrators keep a usable
          audit trail, then purged on the organization’s retention schedule.
        </p>
        <p>
          <strong>Billing records</strong> — kept for as long as accounting law requires, which is
          generally up to 10 years.
        </p>
      </Section>

      <Section title="8. How we protect it">
        <p>
          All traffic is encrypted in transit over HTTPS. Every table in our database is protected
          by row-level security, so a request can only return rows the requesting account is
          entitled to — access is enforced in the database itself, not only in the interface.
          Passwords are hashed by our authentication provider and are never visible to us.
        </p>
        <p>
          No system is perfectly secure. If a breach affects your personal data and presents a risk
          to you, we will notify you and the competent supervisory authority as required by law.
        </p>
      </Section>

      <Section title="9. Your rights">
        <p>Subject to local law, you may ask us to:</p>
        <ul>
          <li>give you a copy of your personal data;</li>
          <li>correct data that is wrong or incomplete;</li>
          <li>delete your data;</li>
          <li>restrict or object to certain processing;</li>
          <li>export your data in a portable format;</li>
          <li>withdraw a consent you previously gave.</li>
        </ul>
        <p>
          You can export your data from the app at any time, and delete your account from your
          profile settings. For anything else, write to{" "}
          <a href={`mailto:${LEGAL_EMAIL}`}>{LEGAL_EMAIL}</a>; we answer within 30 days.
        </p>
        <p>
          If you are in the European Economic Area or the United Kingdom and you believe we have not
          handled your data properly, you may lodge a complaint with your national data protection
          authority.
        </p>
      </Section>

      <Section title="10. Cookies and local storage">
        <p>
          We use only what the Service needs: a cookie or local storage entry to keep you signed in,
          and a stored preference for your theme and time zone. We do not use advertising or
          analytics cookies, so there is no consent banner — because there is nothing to consent to
          beyond what is strictly necessary.
        </p>
      </Section>

      <Section title="11. Children">
        <p>
          The Service is not directed at children under 16. We do not knowingly collect their data.
          If you believe a child has created an account, contact us and we will remove it.
        </p>
      </Section>

      <Section title="12. Changes">
        <p>
          We may update this policy. For material changes we will notify you by email or in the app
          before they take effect. The date at the top of this page always shows the current
          version.
        </p>
      </Section>

      <Section title="13. Contact">
        <p>
          {LEGAL_ENTITY} — <a href={`mailto:${LEGAL_EMAIL}`}>{LEGAL_EMAIL}</a>
          <br />
          Governing law: {LEGAL_JURISDICTION}
        </p>
      </Section>
    </LegalShell>
  );
}
