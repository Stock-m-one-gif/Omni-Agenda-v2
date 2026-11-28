# OmniAgenda — repères pour les agents IA

Lire d'abord `.cursor/rules/omniagenda.mdc` : les invariants y sont, et ils sont réels.

## Commandes

| Tâche | Commande |
|---|---|
| Serveur de dev | `npm run dev` → http://localhost:3000 |
| Vérification des types | `npx tsc --noEmit` (doit rester à zéro) |
| Build | `npm run build` |
| Lint | `npm run lint` |

## Environnement

`.env` contient les six variables Supabase. Pour activer les paiements il manque :
`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO_MONTHLY`,
`STRIPE_PRICE_PRO_YEARLY`, `STRIPE_PRICE_BUSINESS_MONTHLY`, `STRIPE_PRICE_BUSINESS_YEARLY`,
et surtout `SUPABASE_SERVICE_ROLE_KEY` (sans elle le webhook ne peut rien écrire).

## Carte du code

```
src/routes/_authenticated/index.tsx   tableau de bord — le cœur du produit
src/routes/_authenticated/admin.*     console propriétaire (11 écrans)
src/routes/api/public/billing/        webhook Stripe (signature vérifiée, idempotent)
src/components/agenda/                calendrier, dialogues, panneau intelligent
src/lib/plans.ts                      LE SEUL fichier qui connaît les noms de plans
src/lib/entitlements*.ts              résolution du plan — client et serveur, identiques
src/lib/billing/                      driver Stripe + synchronisation
src/lib/agenda-store.ts               requêtes et mutations React Query
supabase/migrations/                  21 migrations, append-only
```

## Définition du « terminé »

`npx tsc --noEmit` passe, `npm run build` passe, et le comportement ajouté est vérifiable
à la main dans le navigateur. « Ça compile » n'est pas terminé.
