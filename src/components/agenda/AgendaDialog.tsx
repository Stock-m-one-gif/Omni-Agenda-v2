import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AGENDA_COLORS, AGENDA_ICONS, type Agenda } from "@/lib/agenda-types";
import { AgendaIcon } from "./AgendaIcon";

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  agenda: Agenda | null;
  onSave: (data: Omit<Agenda, "id" | "created_at">) => void;
}

export function AgendaDialog({ open, onOpenChange, agenda, onSave }: Props) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState(AGENDA_COLORS[0]);
  const [icon, setIcon] = useState(AGENDA_ICONS[0]);

  useEffect(() => {
    if (open) {
      setName(agenda?.name ?? "");
      setDescription(agenda?.description ?? "");
      setColor(agenda?.color ?? AGENDA_COLORS[0]);
      setIcon(agenda?.icon ?? AGENDA_ICONS[0]);
    }
  }, [open, agenda]);

  const submit = () => {
    if (!name.trim()) return;
    onSave({ name: name.trim(), description: description.trim(), color, icon });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{agenda ? "Edit agenda" : "New agenda"}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="ag-name">Name</Label>
            <Input id="ag-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Eclipse Café" autoFocus />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ag-desc">Description</Label>
            <Textarea id="ag-desc" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" rows={2} />
          </div>
          <div className="space-y-1.5">
            <Label>Color</Label>
            <div className="flex flex-wrap gap-2">
              {AGENDA_COLORS.map((c) => (
                <button
                  key={c}
                  onClick={() => setColor(c)}
                  className={cn(
                    "h-8 w-8 rounded-full border-2 transition-transform",
                    color === c ? "scale-110 border-foreground" : "border-transparent",
                  )}
                  style={{ backgroundColor: c }}
                  aria-label={c}
                />
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Icon</Label>
            <div className="grid grid-cols-8 gap-1.5">
              {AGENDA_ICONS.map((i) => (
                <button
                  key={i}
                  onClick={() => setIcon(i)}
                  className={cn(
                    "h-9 w-9 rounded-lg border flex items-center justify-center transition-all",
                    icon === i ? "border-primary bg-primary/10 text-primary" : "hover:bg-accent",
                  )}
                  aria-label={i}
                >
                  <AgendaIcon name={i} className="h-4 w-4" />
                </button>
              ))}
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={!name.trim()}>{agenda ? "Save" : "Create"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
