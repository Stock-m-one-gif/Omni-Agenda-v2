import { Link } from "@tanstack/react-router";
import { Sparkles, Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { FEATURE_META, PLANS, formatPrice, type FeatureKey } from "@/lib/plans";
import { friendlyError, useStartTrial, useSubscription } from "@/lib/subscription";

interface Props {
  feature: FeatureKey | null;
  onOpenChange: (open: boolean) => void;
}

export function UpgradeDialog({ feature, onOpenChange }: Props) {
  const meta = feature ? FEATURE_META[feature] : null;
  const target = PLANS[meta?.requires ?? "pro"];
  const monthly = target.prices[0];
  const { canStartTrial } = useSubscription();
  const startTrial = useStartTrial();

  const onTrial = () => {
    startTrial.mutate(undefined, {
      onSuccess: () => {
        toast.success("Your 7-day Pro trial has started");
        onOpenChange(false);
      },
      onError: (e) => toast.error(friendlyError(e, "Could not start the trial.")),
    });
  };

  return (
    <Dialog open={!!feature} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-primary text-primary-foreground shadow-elegant">
            <Sparkles className="h-5 w-5" />
          </div>
          <DialogTitle className="pt-2">{meta?.label ?? "Upgrade your plan"}</DialogTitle>
          <DialogDescription>{meta?.description}</DialogDescription>
        </DialogHeader>

        <div className="rounded-xl border bg-muted/30 p-4">
          <div className="flex items-baseline justify-between">
            <span className="font-semibold">{target.name}</span>
            <span className="text-sm text-muted-foreground tabular-nums">
              <span className="text-lg font-semibold text-foreground">{formatPrice(monthly.amount)}</span>
              {monthly.suffix}
            </span>
          </div>
          <ul className="mt-3 space-y-1.5">
            {target.highlights.slice(0, 4).map((h) => (
              <li key={h} className="flex items-start gap-2 text-sm text-muted-foreground">
                <Check className="h-4 w-4 text-success shrink-0 mt-0.5" />
                <span>{h}</span>
              </li>
            ))}
          </ul>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Not now</Button>
          <Button asChild variant="outline">
            <Link to="/pricing" onClick={() => onOpenChange(false)}>See plans</Link>
          </Button>
          {canStartTrial && (
            <Button
              onClick={onTrial}
              disabled={startTrial.isPending}
              className="bg-gradient-primary text-primary-foreground"
            >
              {startTrial.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Start 7-day free trial
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
