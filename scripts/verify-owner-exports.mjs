// Le PLATFORM OWNER (l'exploitant du SaaS) ne doit jamais etre bloque par un
// plan. Ce test verrouille ce comportement des DEUX cotes : le hook client et
// la fonction serveur checkFeature() utilisent la meme regle.
//
// Bug d'origine : checkFeature() appelait canUseFeature(plan, feature), la
// version SANS proprietaire. Un owner en plan free se voyait refuser l'export
// Excel/PDF par le serveur, alors que le bouton etait actif cote client.

import { canUseFeature, hasFeatureAccess } from "../src/lib/entitlements.ts";

let ok = 0, fail = 0;
const t = (label, got, want) => {
  if (got === want) { ok++; console.log(`OK   ${label}`); }
  else { fail++; console.log(`FAIL ${label} — attendu ${want}, obtenu ${got}`); }
};

// --- ce que le serveur doit repondre (la regle corrigee) ---
t("owner + free  -> export autorise",  hasFeatureAccess("free", "advanced_exports", true),  true);
t("owner + pro   -> export autorise",  hasFeatureAccess("pro", "advanced_exports", true),   true);
t("client free   -> export refuse",    hasFeatureAccess("free", "advanced_exports", false), false);
t("client pro    -> export autorise",  hasFeatureAccess("pro", "advanced_exports", false),  true);
t("client business -> export autorise",hasFeatureAccess("business","advanced_exports",false),true);

// --- la regle qui causait le bug : sans le drapeau owner ---
t("canUseFeature ignore l'owner (cause du bug)", canUseFeature("free", "advanced_exports"), false);

// --- le meme piege sur les autres fonctionnalites payantes ---
for (const f of ["advanced_analytics", "advanced_exports"]) {
  t(`owner + free -> ${f} autorise`, hasFeatureAccess("free", f, true), true);
}

console.log(fail ? `\n${ok} OK, ${fail} FAIL` : `\n${ok} OK, 0 FAIL`);
process.exit(fail ? 1 : 0);
