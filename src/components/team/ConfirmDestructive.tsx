import { useEffect, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Loader2 } from "lucide-react";

/**
 * Confirmation générique pour une action destructive de l'espace Équipe.
 *
 * Le parti pris est celui de ConfirmRemoveMember : on CHIFFRE les conséquences
 * au lieu de demander « êtes-vous sûr ? ». Une confirmation qui n'annonce rien
 * n'est qu'un clic de plus — l'administrateur apprend ce qu'il a détruit après
 * coup, et rien n'est réversible depuis l'interface.
 *
 * Les conséquences sont chargées à l'ouverture (et non calculées côté client) :
 * seule la base sait combien d'accès dépendent réellement de cette équipe.
 */
export function ConfirmDestructive({
  open,
  onOpenChange,
  title,
  loadConsequences,
  confirmLabel,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  /** Retourne les lignes à afficher, ou null si le chargement a échoué. */
  loadConsequences: () => Promise<string[] | null>;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
}) {
  const [lines, setLines] = useState<string[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState(false);

  useEffect(() => {
    if (!open) {
      setLines(null);
      return;
    }
    let alive = true;
    setLoading(true);
    loadConsequences()
      .then((l) => alive && setLines(l))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // loadConsequences est recréée à chaque rendu du parent ; la mettre en
    // dépendance ferait boucler la requête.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3">
              {loading && (
                <span className="flex items-center gap-2 text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Checking what this affects…
                </span>
              )}

              {!loading && lines && lines.length > 0 && (
                <ul className="list-disc space-y-1 pl-5">
                  {lines.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
              )}

              {!loading && lines && lines.length === 0 && <span>Nothing else is affected.</span>}

              {!loading && (
                <span className="block text-xs">This cannot be undone from the app.</span>
              )}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={working}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={loading || working}
            onClick={async (e) => {
              e.preventDefault();
              setWorking(true);
              await onConfirm();
              setWorking(false);
              onOpenChange(false);
            }}
          >
            {working && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
