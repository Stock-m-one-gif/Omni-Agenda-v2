import { useEffect, useState } from "react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Loader2 } from "lucide-react";

export interface RemovalPreview {
  found: boolean;
  email: string | null;
  role: string;
  status: string;
  is_owner: boolean;
  is_self: boolean;
  is_pending: boolean;
  assigned_events: number;
  agenda_grants: number;
  teams: number;
}

/**
 * Confirmation avant retrait d'un membre.
 *
 * Elle chiffre les conséquences plutôt que de demander « êtes-vous sûr ? ».
 * Un admin qui retire quelqu'un doit savoir combien de tâches vont être
 * désassignées et combien d'accès révoqués AVANT de cliquer, parce que rien
 * de tout cela n'est réversible depuis l'interface.
 */
export function ConfirmRemoveMember({
  open,
  onOpenChange,
  memberLabel,
  loadPreview,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  memberLabel: string;
  loadPreview: () => Promise<RemovalPreview | null>;
  onConfirm: () => Promise<void>;
}) {
  const [preview, setPreview] = useState<RemovalPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState(false);

  useEffect(() => {
    if (!open) {
      setPreview(null);
      return;
    }
    let alive = true;
    setLoading(true);
    loadPreview()
      .then((p) => alive && setPreview(p))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // loadPreview change à chaque rendu du parent ; ne pas le mettre en
    // dépendance, sinon la requête boucle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const blocked = preview?.is_owner || preview?.is_self;
  const consequences =
    preview && !preview.is_pending
      ? [
          preview.assigned_events > 0 &&
            `${preview.assigned_events} task${preview.assigned_events > 1 ? "s" : ""} will be unassigned`,
          preview.agenda_grants > 0 &&
            `${preview.agenda_grants} agenda access${preview.agenda_grants > 1 ? "es" : ""} will be revoked`,
          preview.teams > 0 && `removed from ${preview.teams} team${preview.teams > 1 ? "s" : ""}`,
        ].filter(Boolean)
      : [];

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {preview?.is_pending ? "Cancel this invitation?" : `Remove ${memberLabel}?`}
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3">
              {loading && (
                <span className="flex items-center gap-2 text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Checking what this affects…
                </span>
              )}

              {!loading && preview?.is_owner && (
                <span className="text-destructive">
                  The organization owner cannot be removed. Transfer ownership first.
                </span>
              )}

              {!loading && preview?.is_self && !preview?.is_owner && (
                <span className="text-destructive">You cannot remove yourself.</span>
              )}

              {!loading && preview && !blocked && preview.is_pending && (
                <span>
                  The invitation link stops working immediately and the seat is freed.
                </span>
              )}

              {!loading && preview && !blocked && !preview.is_pending && (
                <>
                  {consequences.length > 0 ? (
                    <ul className="list-disc space-y-1 pl-5">
                      {consequences.map((c) => (
                        <li key={String(c)}>{c}</li>
                      ))}
                    </ul>
                  ) : (
                    <span>They lose access to this organization. Nothing else is affected.</span>
                  )}
                  <span className="block text-xs">
                    Tasks are kept and stay with the organization — only the assignment is cleared.
                    This cannot be undone from the app.
                  </span>
                </>
              )}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={working}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={loading || working || blocked || !preview?.found}
            onClick={async (e) => {
              e.preventDefault();
              setWorking(true);
              await onConfirm();
              setWorking(false);
              onOpenChange(false);
            }}
          >
            {working && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {preview?.is_pending ? "Cancel invitation" : "Remove"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
