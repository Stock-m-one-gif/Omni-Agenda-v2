// Vérifie que la page d'accueil ne promet QUE ce que le produit fait.
//
// Contexte : une version de landing page proposée annonçait 9€ au lieu de 9,99€,
// un plan « Enterprise » inexistant, « membres illimités » alors que la limite
// est 25, un essai de 14 jours alors qu'il est de 7, et des intégrations
// (Google Calendar, Slack, Zoom, SSO/SAML, API) dont aucune n'existe.
// Vendre une fonctionnalité absente est un motif de remboursement — et de
// suspension chez un revendeur comme Paddle.
//
// Ce test lit la page ET plans.ts, et échoue si les deux divergent.
import { readFileSync } from "node:fs";
import { PLANS } from "../src/lib/plans.ts";

const raw = readFileSync("src/routes/index.tsx", "utf8");

// Les commentaires expliquent justement ce qu'il ne faut PAS promettre ; les
// analyser reviendrait à signaler le garde-fou comme une infraction. On ne
// contrôle que ce qui atteint réellement le visiteur.
const page = raw
  .replace(/\/\*[\s\S]*?\*\//g, "")   // blocs /* ... */
  .replace(/^\s*\/\/.*$/gm, "");        // lignes //
let pass = 0, fail = 0;
const check = (label, ok, detail = "") => {
  if (ok) { pass++; console.log(`OK   ${label}`); }
  else { fail++; console.log(`FAIL ${label}${detail ? " — " + detail : ""}`); }
};

// 1. Aucun prix écrit en dur : ils doivent venir de plans.ts via formatPrice().
const hardcodedPrice = page.match(/\b\d+[.,]\d{2}\s*€|€\s*\d+[.,]\d{2}|\b\d+€/g);
check("aucun prix codé en dur dans la page", !hardcodedPrice,
      hardcodedPrice ? `trouvé : ${hardcodedPrice.join(", ")}` : "");

// 2. Aucun plan inventé.
check("aucun plan « Enterprise » inventé", !/Enterprise/i.test(page));

// 3. Aucune intégration inexistante annoncée.
for (const f of ["Google Calendar", "Slack", "Zoom", "SSO", "SAML", "Salesforce"]) {
  check(`n'annonce pas « ${f} »`, !new RegExp(f, "i").test(page));
}

// 4. Aucune affirmation de sécurité invérifiable.
for (const c of ["AES-256", "SOC 2", "ISO 27001", "HIPAA"]) {
  check(`n'affirme pas « ${c} »`, !new RegExp(c, "i").test(page));
}

// 5. Pas de « membres illimités » : la limite BUSINESS est réelle.
check("ne promet pas des membres illimités",
      !/unlimited\s+(team\s+)?members/i.test(page));

// 6. La durée d'essai citée est celle du produit (7 jours).
const trialInPage = page.match(/(\d+)-day free trial/);
const trialInPlans = JSON.stringify(PLANS.pro.highlights).match(/(\d+)-day free trial/);
check("la durée d'essai correspond à plans.ts",
      !trialInPage || (trialInPlans && trialInPage[1] === trialInPlans[1]),
      trialInPage ? `page=${trialInPage[1]}j plans=${trialInPlans?.[1]}j` : "");

// 7. La limite de sièges citée vient bien de plans.ts.
check("la limite de sièges est lue depuis plans.ts",
      page.includes("plan.limits.maxTeamMembers") || page.includes("business.limits.maxTeamMembers"));

// 8. Les quotas du plan gratuit sont lus, pas recopiés.
check("les quotas FREE sont lus depuis plans.ts",
      page.includes("free.limits.agendas") && page.includes("free.limits.eventsPerMonth"));

// 9. Les fonctionnalités listées existent réellement dans les plans.
const realHighlights = Object.values(PLANS).flatMap(p => p.highlights).join(" ").toLowerCase();
for (const claim of ["task assignment", "shared agendas", "activity history"]) {
  check(`« ${claim} » figure bien dans les plans`, realHighlights.includes(claim));
}

console.log(`\n${pass} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
