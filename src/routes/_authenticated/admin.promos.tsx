import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, Plus, Trash2 } from "lucide-react";
import {
  adminDeletePromoCode,
  adminListPromoCodes,
  adminSavePromoCode,
  adminTogglePromoCode,
  type PromoUpsertInput,
} from "@/lib/promo.functions";
import { AdminPageHeader, DataState, TableShell, date, tdCls, thCls } from "@/components/admin/admin-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/_authenticated/admin/promos")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Promo Codes — Owner Console" },
      { name: "description", content: "Create and manage OmniAgenda promotional codes and discounts." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: PromoCodesPage,
});

type Row = {
  id: string;
  code: string;
  description: string | null;
  target_plan: string;
  discount_type: string;
  discount_value: number;
  max_uses: number | null;
  uses_count: number;
  expires_at: string | null;
  active: boolean;
};

type ListResult = { rows: Row[]; total: number };

function PromoCodesPage() {
  const list = useServerFn(adminListPromoCodes);
  const save = useServerFn(adminSavePromoCode);
  const toggle = useServerFn(adminTogglePromoCode);
  const del = useServerFn(adminDeletePromoCode);
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);

  const q = useQuery({
    queryKey: ["admin", "promos", search],
    queryFn: () => list({ data: { search } }),
  });

  const invalidate = () => qc.invalidateQueries({ queryKey: ["admin", "promos"] });

  const createMutation = useMutation({
    mutationFn: (payload: PromoUpsertInput) => save({ data: payload }),
    onSuccess: (res) => {
      if (!res?.ok) return toast.error("Could not save the promo code.");
      toast.success("Promo code saved");
      setOpen(false);
      invalidate();
    },
    onError: () => toast.error("Could not save the promo code."),
  });

  const result = q.data?.ok ? (q.data.data as ListResult) : null;
  const rows = result?.rows ?? [];
  const total = result?.total ?? 0;

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Promo codes"
        description="Discounts and trial offers. All rules are enforced in the backend at redemption time."
        actions={
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button size="sm" className="gap-1.5">
                <Plus className="size-4" /> New code
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>New promo code</DialogTitle>
              </DialogHeader>
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget as HTMLFormElement);
                  createMutation.mutate({
                    code: String(f.get("code") ?? "").toUpperCase(),
                    description: String(f.get("description") ?? "") || undefined,
                    target_plan: String(f.get("target_plan") ?? "pro") as "pro" | "business",
                    discount_type: String(f.get("discount_type") ?? "percent") as "percent" | "fixed",
                    discount_value: Number(f.get("discount_value") ?? 0),
                    max_uses: f.get("max_uses") ? Number(f.get("max_uses")) : null,
                    max_uses_per_user: 1,
                    expires_at: String(f.get("expires_at") ?? "") || undefined,
                    new_users_only: f.get("new_users_only") === "on",
                    active: true,
                  });
                }}
              >
                <div className="grid gap-2">
                  <Label htmlFor="code">Code</Label>
                  <Input id="code" name="code" required placeholder="LAUNCH20" className="uppercase" />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="description">Description</Label>
                  <Input id="description" name="description" placeholder="Launch discount" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="grid gap-2">
                    <Label htmlFor="target_plan">Plan</Label>
                    <select id="target_plan" name="target_plan" className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                      <option value="pro">Pro</option>
                      <option value="business">Business</option>
                    </select>
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="discount_type">Type</Label>
                    <select id="discount_type" name="discount_type" className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                      <option value="percent">Percent %</option>
                      <option value="fixed">Fixed (cents)</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="grid gap-2">
                    <Label htmlFor="discount_value">Value</Label>
                    <Input id="discount_value" name="discount_value" type="number" min={0} required defaultValue={20} />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="max_uses">Max uses</Label>
                    <Input id="max_uses" name="max_uses" type="number" min={1} placeholder="unlimited" />
                  </div>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="expires_at">Expires at</Label>
                  <Input id="expires_at" name="expires_at" type="date" />
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="new_users_only" className="size-4" /> New users only
                </label>
                <DialogFooter>
                  <Button type="submit" disabled={createMutation.isPending}>
                    {createMutation.isPending ? <Loader2 className="size-4 animate-spin" /> : "Create code"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        }
      />

      <Input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search codes…"
        className="max-w-xs"
      />
      {!q.isLoading && (
        <p className="text-sm text-muted-foreground">
          {total} code{total !== 1 ? "s" : ""}
        </p>
      )}

      <DataState loading={q.isLoading} error={q.error} empty={!rows.length} emptyLabel="No promo codes yet.">
        <TableShell>
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-muted/40">
              <tr>
                <th className={thCls}>Code</th>
                <th className={thCls}>Plan</th>
                <th className={thCls}>Discount</th>
                <th className={thCls}>Usage</th>
                <th className={thCls}>Expires</th>
                <th className={thCls}>Active</th>
                <th className={thCls} />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-border/60 last:border-0">
                  <td className={tdCls}>
                    <span className="font-mono font-medium">{r.code}</span>
                    {r.description ? <p className="text-xs text-muted-foreground">{r.description}</p> : null}
                  </td>
                  <td className={tdCls}>{r.target_plan}</td>
                  <td className={tdCls}>
                    {r.discount_type === "percent" ? `${r.discount_value}%` : `€${(r.discount_value / 100).toFixed(2)}`}
                  </td>
                  <td className={tdCls}>
                    {r.uses_count ?? 0}
                    {r.max_uses ? ` / ${r.max_uses}` : ""}
                  </td>
                  <td className={tdCls}>{r.expires_at ? date(r.expires_at) : "—"}</td>
                  <td className={tdCls}>
                    <Switch
                      checked={r.active}
                      onCheckedChange={async (v) => {
                        await toggle({ data: { id: r.id, active: v } });
                        invalidate();
                      }}
                    />
                  </td>
                  <td className={tdCls}>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Delete ${r.code}`}
                      onClick={async () => {
                        await del({ data: { id: r.id } });
                        invalidate();
                      }}
                    >
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableShell>
      </DataState>
    </div>
  );
}
