import { useEffect, useState } from "react";
import { Copy, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import type { Agenda, AgendaEvent, EventType, Priority } from "@/lib/agenda-types";
import { EVENT_TYPE_META } from "@/lib/agenda-types";

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  event: AgendaEvent | null;
  defaults: { agenda_id: string; date: string; type: EventType };
  agendas: Agenda[];
  onSave: (data: Omit<AgendaEvent, "id" | "created_at">) => void;
  onDelete?: (id: string) => void;
  onDuplicate?: (id: string) => void;
}

export function EventDialog({ open, onOpenChange, event, defaults, agendas, onSave, onDelete, onDuplicate }: Props) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [amount, setAmount] = useState("");
  const [type, setType] = useState<EventType>("custom");
  const [priority, setPriority] = useState<Priority>("medium");
  const [agendaId, setAgendaId] = useState("");
  const [status, setStatus] = useState<"pending" | "completed">("pending");

  useEffect(() => {
    if (!open) return;
    setTitle(event?.title ?? "");
    setDescription(event?.description ?? "");
    setDate(event?.date ?? defaults.date);
    setTime(event?.time ?? "");
    setAmount(event?.amount != null ? String(event.amount) : "");
    setType(event?.type ?? defaults.type);
    setPriority(event?.priority ?? "medium");
    setAgendaId(event?.agenda_id ?? defaults.agenda_id);
    setStatus(event?.status ?? "pending");
  }, [open, event, defaults]);

  const submit = () => {
    if (!title.trim() || !agendaId) return;
    onSave({
      title: title.trim(),
      description: description.trim() || undefined,
      date,
      time: time || undefined,
      amount: amount ? Number(amount) : undefined,
      type,
      priority,
      status,
      agenda_id: agendaId,
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{event ? "Edit event" : "New event"}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="ev-title">Title</Label>
            <Input id="ev-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Coffee bean restock" autoFocus />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ev-desc">Description</Label>
            <Textarea id="ev-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="ev-date">Date</Label>
              <Input id="ev-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ev-time">Time</Label>
              <Input id="ev-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Type</Label>
              <Select value={type} onValueChange={(v) => setType(v as EventType)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(EVENT_TYPE_META) as EventType[]).map((t) => (
                    <SelectItem key={t} value={t}>{EVENT_TYPE_META[t].label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ev-amount">Amount</Label>
              <Input id="ev-amount" type="number" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Priority</Label>
              <Select value={priority} onValueChange={(v) => setPriority(v as Priority)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="low">Low</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="high">High</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Agenda</Label>
              <Select value={agendaId} onValueChange={setAgendaId}>
                <SelectTrigger><SelectValue placeholder="Choose agenda" /></SelectTrigger>
                <SelectContent>
                  {agendas.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      <span className="inline-flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: a.color }} />
                        {a.name}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {event && (
            <div className="flex items-center gap-2">
              <input
                id="ev-completed"
                type="checkbox"
                checked={status === "completed"}
                onChange={(e) => setStatus(e.target.checked ? "completed" : "pending")}
                className="h-4 w-4 rounded border-input"
              />
              <Label htmlFor="ev-completed" className="cursor-pointer">Mark as completed</Label>
            </div>
          )}
        </div>

        <DialogFooter className="flex sm:justify-between sm:items-center gap-2">
          {event ? (
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => { onDuplicate?.(event.id); onOpenChange(false); }}>
                <Copy className="h-4 w-4 mr-1" /> Duplicate
              </Button>
              <Button variant="ghost" size="sm" className="text-destructive hover:bg-destructive/10" onClick={() => { onDelete?.(event.id); onOpenChange(false); }}>
                <Trash2 className="h-4 w-4 mr-1" /> Delete
              </Button>
            </div>
          ) : <div />}
          <div className="flex gap-2 ml-auto">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button onClick={submit} disabled={!title.trim() || !agendaId}>{event ? "Save" : "Create"}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
