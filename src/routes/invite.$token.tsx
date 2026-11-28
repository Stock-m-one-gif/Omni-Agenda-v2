import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { acceptInvite, peekInvite } from "@/lib/organizations.functions";
import { Button } from "@/components/ui/button";
import { CalendarDays, Loader2, ShieldCheck, XCircle } from "lucide-react";

/**
 * Page d'atterrissage d'un lien d'invitation.
 *
 * Accessible sans connexion : la personne doit pouvoir lire « vous êtes invité
 * à rejoindre X » AVANT de créer un compte. Elle n'affiche jamais l'adresse
 * complète invitée — seulement un indice (c***@exemple.com) — pour qu'un lien
 * qui circule ne divulgue pas d'adresse.
 */
export const Route = createFileRoute("/invite/$token")({
  ssr: false,
  component: InvitePage,
});

const MOTIFS: Record<string, string> = {
  NOT_FOUND: "Ce lien d'invitation n'existe pas.",
  EXPIRED: "Cette invitation a expiré. Demandez-en une nouvelle.",
  REVOKED: "Cette invitation a été annulée.",
  ALREADY_USED: "Cette invitation a déjà été utilisée.",
  EMAIL_MISMATCH: "Ce lien a été envoyé à une autre adresse. Connectez-vous avec l'adresse invitée.",
  EMAIL_NOT_CONFIRMED: "Confirmez d'abord votre adresse e-mail, puis rouvrez ce lien.",
  NOT_SIGNED_IN: "Connectez-vous pour accepter cette invitation.",
  NOT_CONFIGURED: "Configuration du serveur incomplète.",
};

function InvitePage() {
  const { token } = Route.useParams();
  const navigate = useNavigate();

  const [chargement, setChargement] = useState(true);
  const [invitation, setInvitation] = useState<{
    organization_name: string;
    role: string;
    email_hint: string;
    expires_at: string;
  } | null>(null);
  const [motif, setMotif] = useState<string | null>(null);
  const [connecte, setConnecte] = useState(false);
  const [envoi, setEnvoi] = useState(false);

  useEffect(() => {
    let vivant = true;
    (async () => {
      const [{ data: auth }, res] = await Promise.all([
        supabase.auth.getUser(),
        peekInvite({ data: { token } }),
      ]);
      if (!vivant) return;
      setConnecte(Boolean(auth.user));
      if (res && "valid" in res && res.valid) {
        setInvitation(res as never);
      } else {
        setMotif((res as { reason?: string })?.reason ?? "NOT_FOUND");
      }
      setChargement(false);
    })();
    return () => {
      vivant = false;
    };
  }, [token]);

  const accepter = async () => {
    setEnvoi(true);
    const res = await acceptInvite({ data: { token } });
    setEnvoi(false);
    if (res?.ok) {
      navigate({ to: "/team", replace: true });
      return;
    }
    setMotif(res?.reason ?? "NOT_FOUND");
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-b from-background to-muted/40 p-4">
      <div className="w-full max-w-md rounded-2xl border bg-card p-8 shadow-sm">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <CalendarDays className="h-5 w-5" />
          </div>
          <div>
            <p className="font-semibold leading-tight">Omni Agenda</p>
            <p className="text-sm text-muted-foreground">Invitation</p>
          </div>
        </div>

        {chargement && (
          <div className="flex items-center gap-2 py-8 text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Vérification du lien…
          </div>
        )}

        {!chargement && invitation && (
          <>
            <h1 className="text-xl font-semibold">
              Vous êtes invité à rejoindre « {invitation.organization_name} »
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Rôle proposé : <strong>{invitation.role}</strong>
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              Invitation envoyée à <strong>{invitation.email_hint}</strong>
            </p>

            <div className="mt-5 flex items-start gap-2 rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Ce lien est personnel. Vous devez être connecté avec l'adresse invitée, et l'avoir
                confirmée, pour l'accepter.
              </span>
            </div>

            {motif && (
              <p className="mt-4 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
                {MOTIFS[motif] ?? motif}
              </p>
            )}

            <div className="mt-6">
              {connecte ? (
                <Button className="w-full" onClick={accepter} disabled={envoi}>
                  {envoi && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Accepter l'invitation
                </Button>
              ) : (
                <>
                  <Button className="w-full" asChild>
                    <Link to="/auth" search={{ redirect: `/invite/${token}` } as never}>
                      Se connecter pour accepter
                    </Link>
                  </Button>
                  <p className="mt-3 text-center text-xs text-muted-foreground">
                    Pas encore de compte ? Créez-le avec l'adresse invitée, puis rouvrez ce lien.
                  </p>
                </>
              )}
            </div>
          </>
        )}

        {!chargement && !invitation && (
          <>
            <div className="flex items-center gap-2 text-destructive">
              <XCircle className="h-5 w-5" />
              <h1 className="text-lg font-semibold">Lien inutilisable</h1>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">{MOTIFS[motif ?? ""] ?? MOTIFS.NOT_FOUND}</p>
            <Button className="mt-6 w-full" variant="outline" asChild>
              <Link to="/">Retour à l'accueil</Link>
            </Button>
          </>
        )}
      </div>
    </main>
  );
}
