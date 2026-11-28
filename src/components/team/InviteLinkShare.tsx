import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Check, Copy, Mail, MessageCircle, Send, Share2 } from "lucide-react";

/**
 * Partage d'un lien d'invitation.
 *
 * L'envoi d'e-mails n'est pas encore branché côté serveur, donc le lien est
 * remis à la personne qui invite pour qu'elle le transmette elle-même.
 *
 * Sur mobile, `navigator.share` ouvre la feuille de partage native — celle qui
 * propose WhatsApp, Telegram, Messages, etc. Sur ordinateur, cette API n'existe
 * quasiment jamais : on affiche donc les raccourcis directs, qui ouvrent la
 * version web de chaque application. Les deux chemins coexistent, la feuille
 * native étant simplement mise en avant quand elle est disponible.
 */
export function InviteLinkShare({
  link,
  email,
  organizationName,
  expiresAt,
}: {
  link: string;
  email: string;
  organizationName: string;
  expiresAt?: string | null;
}) {
  const [copied, setCopied] = useState(false);

  const message =
    `Bonjour,\n\n` +
    `Vous êtes invité à rejoindre « ${organizationName} » sur Omni Agenda.\n\n` +
    `Ouvrez ce lien pour accepter :\n${link}\n\n` +
    `Le lien est personnel et expire dans 7 jours.`;

  const canShareNatively = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      toast.success("Lien copié");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard refusé (page non sécurisée, permission) : le champ ci-dessous
      // reste sélectionnable à la main.
      toast.error("Copie impossible — sélectionnez le lien manuellement");
    }
  };

  const shareNative = async () => {
    try {
      await navigator.share({
        title: `Invitation — ${organizationName}`,
        text: message,
      });
    } catch {
      // L'utilisateur a fermé la feuille de partage : ce n'est pas une erreur.
    }
  };

  const openExternal = (url: string) => window.open(url, "_blank", "noopener,noreferrer");

  const expiryLabel = expiresAt
    ? new Date(expiresAt).toLocaleDateString(undefined, { day: "numeric", month: "long" })
    : null;

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
        L'invitation pour <strong>{email}</strong> est prête. L'envoi automatique d'e-mails n'est pas
        encore activé : transmettez le lien vous-même.
        {expiryLabel && <> Il expire le {expiryLabel}.</>}
      </div>

      <div className="flex gap-2">
        <Input readOnly value={link} onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" />
        <Button type="button" variant="outline" onClick={copy} aria-label="Copier le lien">
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
        </Button>
      </div>

      {canShareNatively && (
        <Button type="button" className="w-full" onClick={shareNative}>
          <Share2 className="mr-2 h-4 w-4" />
          Partager
        </Button>
      )}

      <div>
        <p className="mb-2 text-xs uppercase tracking-wide text-muted-foreground">
          {canShareNatively ? "Ou directement" : "Envoyer via"}
        </p>
        <div className="grid grid-cols-3 gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => openExternal(`https://wa.me/?text=${encodeURIComponent(message)}`)}
          >
            <MessageCircle className="mr-2 h-4 w-4" />
            WhatsApp
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              openExternal(
                `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(
                  `Invitation à rejoindre « ${organizationName} » sur Omni Agenda`,
                )}`,
              )
            }
          >
            <Send className="mr-2 h-4 w-4" />
            Telegram
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              openExternal(
                `mailto:${encodeURIComponent(email)}` +
                  `?subject=${encodeURIComponent(`Invitation — ${organizationName}`)}` +
                  `&body=${encodeURIComponent(message)}`,
              )
            }
          >
            <Mail className="mr-2 h-4 w-4" />
            E-mail
          </Button>
        </div>
      </div>
    </div>
  );
}
