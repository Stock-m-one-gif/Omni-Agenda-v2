import { Lock, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { FEATURE_META, type FeatureKey } from "@/lib/plans";
import { useSubscription } from "@/lib/subscription";

interface Props {
  feature: FeatureKey;
  onUpgrade: (feature: FeatureKey) => void;
  className?: string;
  children: React.ReactNode;
}

/**
 * Renders children when the plan allows the feature, otherwise blurs them
 * behind an upgrade overlay. UI-level gating only — the database stays the
 * source of truth for what a user can actually do.
 */
export function ProGate({ feature, onUpgrade, className, children }: Props) {
  const { can } = useSubscription();
  if (can(feature)) return <>{children}</>;

  const meta = FEATURE_META[feature];
  return (
    <div className={cn("relative overflow-hidden rounded-2xl", className)}>
      <div aria-hidden className="pointer-events-none select-none blur-[6px] opacity-40">
        {children}
      </div>
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background/60 p-4 text-center backdrop-blur-[2px]">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-primary text-primary-foreground shadow-elegant">
          <Lock className="h-4 w-4" />
        </div>
        <p className="text-sm font-semibold">{meta.label}</p>
        <p className="max-w-xs text-xs text-muted-foreground">{meta.description}</p>
        <Button size="sm" className="mt-1 gap-1.5 bg-gradient-primary text-primary-foreground" onClick={() => onUpgrade(feature)}>
          <Sparkles className="h-3.5 w-3.5" /> Unlock with {meta.requires === "business" ? "Business" : "Pro"}
        </Button>
      </div>
    </div>
  );
}
