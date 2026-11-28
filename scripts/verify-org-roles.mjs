// Vérification du palier `manager` : on exécute la VRAIE table de permissions
// (compilée depuis src/lib/permissions.ts), pas une copie.
import { ORG_ROLE_BASELINE, orgRoleGrants } from "../src/lib/permissions.ts";

let pass = 0,
  fail = 0;
const check = (label, actual, expected) => {
  if (actual === expected) {
    pass++;
    console.log(`OK   ${label}`);
  } else {
    fail++;
    console.log(`FAIL ${label} — attendu ${expected}, obtenu ${actual}`);
  }
};

// --- Ce que `manager` DOIT pouvoir : le travail ---------------------------
check("manager voit les agendas partagés", orgRoleGrants("manager", "shared.view"), true);
check("manager crée un agenda partagé", orgRoleGrants("manager", "shared.create"), true);
check("manager gère l'accès partagé", orgRoleGrants("manager", "shared.manage_access"), true);
check("manager partage un agenda", orgRoleGrants("manager", "agenda.share"), true);
check("manager assigne des tâches", orgRoleGrants("manager", "tasks.assign"), true);
check("manager modifie les événements équipe", orgRoleGrants("manager", "events.edit_all"), true);
check("manager voit les analytics", orgRoleGrants("manager", "analytics.view"), true);
check("manager voit l'onglet Équipes", orgRoleGrants("manager", "team.view"), true);
check("manager voit l'activité", orgRoleGrants("manager", "activity.view"), true);

// --- Ce que `manager` NE DOIT PAS pouvoir : les personnes et l'argent -----
check("manager n'ajoute PAS de membre", orgRoleGrants("manager", "team.add_members"), false);
check("manager ne retire PAS de membre", orgRoleGrants("manager", "team.remove_members"), false);
check(
  "manager ne gère PAS les permissions",
  orgRoleGrants("manager", "team.manage_permissions"),
  false,
);
check("manager ne touche PAS aux réglages", orgRoleGrants("manager", "team.settings"), false);
check("manager n'exporte PAS les analytics", orgRoleGrants("manager", "analytics.export"), false);
check("manager n'a PAS le joker team.*", orgRoleGrants("manager", "team.*"), false);

// --- `member` ne gagne rien : régression interdite ------------------------
check("member ne voit RIEN d'office (shared)", orgRoleGrants("member", "shared.view"), false);
check("member ne voit RIEN d'office (team)", orgRoleGrants("member", "team.view"), false);
check("member n'assigne PAS de tâches", orgRoleGrants("member", "tasks.assign"), false);
check("baseline member est vide", ORG_ROLE_BASELINE.member.length, 0);

// --- owner / admin restent illimités --------------------------------------
check("admin illimité", orgRoleGrants("admin", "team.remove_members"), true);
check("owner illimité", orgRoleGrants("owner", "analytics.export"), true);

// --- Un rôle inconnu ou absent n'accorde rien -----------------------------
check("rôle null n'accorde rien", orgRoleGrants(null, "shared.view"), false);
check("rôle inconnu n'accorde rien", orgRoleGrants("stagiaire", "shared.view"), false);

console.log(`\n${pass} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
