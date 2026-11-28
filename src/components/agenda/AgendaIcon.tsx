import * as Icons from "lucide-react";
import type { LucideIcon } from "lucide-react";

export const AgendaIcon = ({ name, className }: { name: string; className?: string }) => {
  const Icon = ((Icons as unknown as Record<string, LucideIcon>)[name] ?? Icons.Circle) as LucideIcon;
  return <Icon className={className} />;
};
