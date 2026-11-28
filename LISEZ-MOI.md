# Landing page + pages légales

## ⚠️ Avant toute mise en ligne — 5 valeurs à remplir

Ouvre `src/lib/brand.ts`, tout en bas. Cinq constantes portent la mention
`[À REMPLIR]`. **Ce sont les seules choses que je ne peux pas inventer à ta
place**, et publier une politique qui nomme une entité inexistante est pire
que ne pas en avoir :

```ts
LEGAL_ENTITY       // ta raison sociale exacte
LEGAL_EMAIL        // e-mail de contact légal
LEGAL_JURISDICTION // pays du droit applicable
DATA_REGION        // Supabase → Settings → General → Region
MERCHANT_OF_RECORD // déjà rempli : Paddle.com Market Ltd
```

Le `DATA_REGION` n'est pas cosmétique : c'est une mention RGPD. Va la lire
dans ton tableau de bord Supabase, ne la devine pas.

## Le changement de routes

L'app était à `/`, ce qui ne laissait aucune place à une page publique — un
visiteur tombait directement sur l'écran de connexion.

| Avant | Après |
|---|---|
| `/` → l'application | `/` → **page d'accueil publique** |
| — | `/app` → l'application |
| — | `/terms`, `/privacy` |

Les liens « retour » internes à l'app pointent désormais vers `/app`, et la
connexion redirige vers `/app`. Les pages publiques (auth, invitation,
tarifs) renvoient vers `/`, la page d'accueil — ce qui est le bon comportement.

## Contenu : ce qui est affirmé, et pourquoi

**Les prix, quotas et limites ne sont pas écrits dans la page.** Ils sont lus
depuis `src/lib/plans.ts` (`formatPrice`, `plan.limits.maxTeamMembers`,
`free.limits.eventsPerMonth`…). Une hausse de tarif ne peut donc pas laisser
une promesse périmée en ligne.

**Rien n'est promis qui n'existe pas.** Pas de Google Calendar, pas de Slack,
pas de SSO, pas d'« AES-256 », pas de plan Enterprise, pas de « membres
illimités ». La limite de 25 membres est affichée, pas cachée.

L'angle retenu est **agenda + argent dans le même outil** — c'est ce qui te
distingue réellement, et c'est justement ce que les concurrents ne font pas.

## Un test qui empêche la page de mentir

```
npm run verify:landing
```

19 contrôles qui comparent la page à `plans.ts` : prix codés en dur,
intégrations inexistantes, certifications non détenues, durée d'essai,
limite de sièges.

Vérifié en injectant une fausse promesse (« Google Calendar sync ») :
le test passe de `19 OK` à `18 OK, 1 FAIL`. Un test incapable de détecter
la panne qu'il prétend couvrir ne sert à rien.

## ⚖️ Les documents légaux — à faire relire

Ils sont sérieux et couvrent ce qu'un revendeur attend : merchant of record,
droit de rétractation UE de 14 jours, données réellement collectées
(construites depuis ton schéma, pas depuis un modèle générique), durées de
conservation, droits RGPD, sous-traitants nommés.

**Je ne suis pas juriste.** Ce sont de bonnes bases, suffisantes pour ouvrir
un compte Paddle et lancer. Dès que le revenu devient sérieux, fais-les
relire par un avocat.

## Installation

Copier `src/` et `scripts/` par-dessus le projet, puis :

    npm run dev

Ajoute dans `package.json` → `"scripts"` :

    "verify:landing": "vite-node scripts/verify-landing-claims.mjs"

## Vérifié avant livraison

typecheck propre · build réussi · 23/23 rôles · 7/7 types · 19/19 landing ·
0 erreur de lint sur les nouveaux fichiers.

**Non vérifié :** le rendu visuel. Le sandbox ne peut pas héberger le runtime
Worker de ce build, donc je n'ai pas pu ouvrir la page. Regarde-la sur ta
machine avant de la publier.
