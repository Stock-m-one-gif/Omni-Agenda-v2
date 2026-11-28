/**
 * Identité de la marque — SOURCE UNIQUE.
 *
 * Avant ce fichier, le nom du produit était écrit à la main à 42 endroits, en
 * quatre orthographes différentes :
 *
 *     35 ×  "Omni Agenda"     (avec espace)
 *      5 ×  "omni-agenda"     (slug de fichiers)
 *      4 ×  "OmniAgenda"      (collé)
 *      3 ×  "OMNI AGENDA"     (titres de page)
 *
 * Renommer le produit voulait donc dire retrouver 42 occurrences sans en
 * oublier une — et les quatre variantes garantissaient qu'on en oublierait.
 *
 * Désormais : changer les valeurs ci-dessous suffit. Tout le reste suit.
 */

/** Le nom affiché partout dans l'interface. */
export const BRAND_NAME = "Omni Agenda";

/** Version compacte, sans espace — logos, e-mails, mentions serrées. */
export const BRAND_NAME_COMPACT = "OmniAgenda";

/** Titres de page et balises Open Graph. */
export const BRAND_TITLE = "OMNI AGENDA";

/**
 * Identifiant technique : noms de fichiers exportés, identifiant du serveur MCP.
 * Minuscules, sans accents ni espaces — ne jamais y mettre de ponctuation.
 */
export const BRAND_SLUG = "omni-agenda";

/** Le domaine, une fois choisi. Sert aux liens d'invitation et aux e-mails. */
export const BRAND_DOMAIN = "";

/** Phrase d'accroche, utilisée dans les métadonnées de partage. */
export const BRAND_TAGLINE = "Agenda, tasks, finances and team productivity in one place.";

/** Titre complet pour une page : « Team — Omni Agenda ». */
export const pageTitle = (section?: string) =>
  section ? `${section} — ${BRAND_NAME}` : BRAND_TITLE;

/** Nom de fichier exporté : « omni-agenda-report-2026-08-27.csv ». */
export const exportFileName = (kind: string, date: string, ext: string) =>
  `${BRAND_SLUG}-${kind}-${date}.${ext}`;

/* ------------------------------------------------------------------ légal --
 * Les pages Terms et Privacy lisent ces constantes plutôt que d'écrire les
 * informations en dur. Deux raisons : elles apparaissent à plusieurs endroits
 * dans les deux documents, et surtout ce sont les seules valeurs qu'un modèle
 * ne peut pas deviner à ta place.
 *
 * ⚠️ À REMPLIR AVANT TOUTE MISE EN LIGNE. Publier une politique qui nomme une
 * entité inexistante est pire que ne pas en avoir : c'est une déclaration
 * fausse faite aux clients et à l'autorité de contrôle.
 */

/** Ta raison sociale exacte. Ex. « Mehdi Afroukh, auto-entrepreneur (Maroc) »
 *  ou « OmniAgenda SARL, RC 123456 Casablanca ». PAS un nom inventé. */
export const LEGAL_ENTITY = "[À REMPLIR — raison sociale exacte]";

/** Adresse e-mail de contact pour les demandes légales et RGPD. */
export const LEGAL_EMAIL = "[À REMPLIR — ex. legal@tondomaine.com]";

/** Droit applicable. Ex. « Morocco » ou « France ». */
export const LEGAL_JURISDICTION = "[À REMPLIR — pays]";

/** Région d'hébergement du projet Supabase : à lire dans Supabase →
 *  Settings → General → Region. Ne pas deviner : c'est une mention RGPD. */
export const DATA_REGION = "[À REMPLIR — ex. EU (Frankfurt)]";

/** Le revendeur officiel. Paddle est Merchant of Record : c'est LUI le vendeur
 *  légal, ce qui doit être écrit noir sur blanc dans les CGV. */
export const MERCHANT_OF_RECORD = "Paddle.com Market Ltd";

/** Date de dernière mise à jour, affichée en tête des deux documents. */
export const LEGAL_UPDATED = "27 August 2026";
