// Vérifie que le front connaît TOUS les types d'événement que la base produit.
//
// Contexte : `task` existait en base depuis 20260816193838 (perm_module_for_type
// mappe 'task' -> module 'tasks'), mais pas dans EVENT_TYPE_META. Dès qu'une
// tâche d'équipe apparaissait dans le calendrier, EventChip lisait
// EVENT_TYPE_META[ev.type].bg sur undefined et TOUTE la page d'accueil tombait.
import { EVENT_TYPE_META } from "../src/lib/agenda-types.ts";

// Les types que la base sait produire (perm_module_for_type + createTeamTask).
const FROM_DB = ["revenue", "expense", "transfer", "reminder", "purchase", "task", "custom"];

let pass = 0,
  fail = 0;
for (const t of FROM_DB) {
  const meta = EVENT_TYPE_META[t];
  const ok = meta && meta.bg && meta.color && meta.ring && meta.label;
  if (ok) {
    pass++;
    console.log(`OK   ${t.padEnd(9)} → ${meta.label}`);
  } else {
    fail++;
    console.log(`FAIL ${t.padEnd(9)} → absent ou incomplet (plantage garanti dans EventChip)`);
  }
}

console.log(`\n${pass} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
