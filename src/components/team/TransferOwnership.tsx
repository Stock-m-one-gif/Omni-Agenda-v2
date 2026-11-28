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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AlertTriangle, Loader2 } from "lucide-react";

export interface TransferTarget {
  member_id: string;
  user_id: string;
  email: string | null;
  role: string;
  joined_at: string | null;
}

export interface TransferPreview {
  ok: boolean;
  reason?: string;
  target_email: string | null;
  target_role: string;
  current_plan: string;
  members: number;
  agendas: number;
  teams: number;
  billing_follows: boolean;
  target_has_business: boolean;
}

const REASONS: Record<string, string> = {
  NOT_FOUND: "This member no longer exists.",
  TARGET_NOT_REGISTERED: "This person has not accepted their invitation yet.",
  TARGET_NOT_ACTIVE: "This member is not active in the organization.",
  TARGET_EMAIL_UNCONFIRMED: "This person has not confirmed their email address yet.",
  ALREADY_OWNER: "This person already owns the organization.",
  ORGANIZATION_NOT_FOUND: "Organization not found.",
};

/**
 * Transfert de propriété.
 *
 * Deux différences volontaires avec les autres confirmations de l'écran :
 *
 *  1. On exige la saisie de l'e-mail du destinataire. Le transfert est
 *     irréversible sans l'accord de la personne qui reçoit — un simple clic ne
 *     suffit pas pour céder une société.
 *
 *  2. On annonce explicitement le déplacement de la FACTURATION. C'est la
 *     conséquence que personne ne devine : le plan de l'organisation est résolu
 *     sur l'abonnement du propriétaire. Si le destinataire n'a pas BUSINESS,
 *     l'organisation retombe à 1 siège — d'où l'avertissement dédié.
 */
export function TransferOwnership({
  open,
  onOpenChange,
  targets,
  loadPreview,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  targets: TransferTarget[];
  loadPreview: (memberId: string) => Promise<TransferPreview | null>;
  onConfirm: (memberId: string) => Promise<void>;
}) {
  const [memberId, setMemberId] = useState<string>("");
  const [preview, setPreview] = useState<TransferPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState(false);
  const [typed, setTyped] = useState("");

  useEffect(() => {
    if (!open) {
      setMemberId("");
      setPreview(null);
      setTyped("");
    }
  }, [open]);

  useEffect(() => {
    if (!memberId) {
      setPreview(null);
      return;
    }
    let alive = true;
    setLoading(true);
    setTyped("");
    loadPreview(memberId)
      .then((p) => alive && setPreview(p))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // loadPreview est recréée à chaque rendu du parent ; la mettre en
    // dépendance ferait boucler la requête.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberId]);

  const expected = (preview?.target_email ?? "").trim().toLowerCase();
  const matches = expected.length > 0 && typed.trim().toLowerCase() === expected;
  const ready = !!preview?.ok && matches && !loading && !working;

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Transfer ownership</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-4">
              {targets.length === 0 ? (
                <span>
                  There is no one to transfer to. The new owner must be an active member who has
                  confirmed their email address.
                </span>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="transfer-target">New owner</Label>
                    <select
                      id="transfer-target"
                      value={memberId}
                      onChange={(e) => setMemberId(e.target.value)}
                      className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                    >
                      <option value="">Select a member…</option>
                      {targets.map((t) => (
                        <option key={t.member_id} value={t.member_id}>
                          {t.email ?? t.user_id} · {t.role}
                        </option>
                      ))}
                    </select>
                  </div>

                  {loading && (
                    <span className="flex items-center gap-2 text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Checking…
                    </span>
                  )}

                  {!loading && preview && !preview.ok && (
                    <span className="text-destructive">
                      {REASONS[preview.reason ?? ""] ?? "This member cannot become the owner."}
                    </span>
                  )}

                  {!loading && preview?.ok && (
                    <>
                      <ul className="list-disc space-y-1 pl-5">
                        <li>
                          You become <strong>admin</strong> — you keep managing members, teams and
                          agendas.
                        </li>
                        <li>
                          {preview.members} member{preview.members > 1 ? "s" : ""},{" "}
                          {preview.agendas} shared agenda{preview.agendas > 1 ? "s" : ""} and{" "}
                          {preview.teams} team{preview.teams > 1 ? "s" : ""} move with the
                          organization. Nothing is deleted.
                        </li>
                        <li>
                          Only the new owner can transfer it again, or delete the organization.
                        </li>
                      </ul>

                      {/* La conséquence que personne n'anticipe. */}
                      {!preview.target_has_business ? (
                        <div className="flex gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3">
                          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
                          <span className="text-xs">
                            <strong>Billing follows ownership.</strong> This organization is on{" "}
                            <strong>{preview.current_plan}</strong> through your subscription.{" "}
                            {preview.target_email} does not have a Business subscription, so the
                            organization will fall back to <strong>1 seat</strong> until they
                            subscribe. Your own subscription is not transferred or cancelled.
                          </span>
                        </div>
                      ) : (
                        <span className="block text-xs">
                          Billing follows ownership. {preview.target_email} already has a Business
                          subscription, so seats are unaffected. Your own subscription is not
                          transferred or cancelled.
                        </span>
                      )}

                      <div className="space-y-1.5">
                        <Label htmlFor="transfer-confirm">
                          Type <strong>{preview.target_email}</strong> to confirm
                        </Label>
                        <Input
                          id="transfer-confirm"
                          value={typed}
                          onChange={(e) => setTyped(e.target.value)}
                          autoComplete="off"
                          placeholder={preview.target_email ?? ""}
                        />
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={working}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={!ready}
            onClick={async (e) => {
              e.preventDefault();
              setWorking(true);
              await onConfirm(memberId);
              setWorking(false);
              onOpenChange(false);
            }}
          >
            {working && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Transfer ownership
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
