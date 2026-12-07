import { WebPushSettings } from "@/components/agenda/WebPushSettings";
import { signOutWithPushCleanup } from "@/lib/web-push";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useAgendaStore, useUserProfile } from "@/lib/agenda-store";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { ArrowLeft, LogOut, Loader2, Check, Trash2, AlertTriangle, Bell, Sparkles, Lock, ShieldCheck } from "lucide-react";
import { useSubscription, useStartTrial, friendlyError } from "@/lib/subscription";
import { PLANS, type FeatureKey } from "@/lib/plans";
import { useIsAdmin } from "@/lib/use-admin";
import { UpgradeDialog } from "@/components/agenda/UpgradeDialog";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { listTransactions, setCancelAtPeriodEnd } from "@/lib/billing.functions";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import {
  LEAD_TIME_OPTIONS,
  getNotificationPermission,
  requestNotificationPermission,
} from "@/lib/notifications";

export const Route = createFileRoute("/_authenticated/profile")({
  ssr: false,
  head: () => ({ meta: [{ title: "Profile — Omni Agenda" }] }),
  component: ProfilePage,
});

function ProfilePage() {
  const { profile, loading, updateProfile } = useUserProfile();
  const { deleteAllEvents, events } = useAgendaStore();
  const {
    plan, subscription, isFree, isTrialing, trialDaysLeft, canStartTrial, limits,
    refetch: refetchSubscription,
  } = useSubscription();
  const startTrial = useStartTrial();
  const { isAdmin } = useIsAdmin();
  const [gate, setGate] = useState<FeatureKey | null>(null);
  const allowedLeads = limits.reminderLeadTimes;
  const multipleReminders = limits.multipleReminders;

  /** Past plan changes for this account, newest first. */
  const { data: history = [] } = useQuery({
    queryKey: ["subscription-events"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("subscription_events")
        .select("id, event_type, to_plan, created_at")
        .order("created_at", { ascending: false })
        .limit(8);
      if (error) throw error;
      return data;
    },
  });
  /** Payments recorded by the billing webhooks, newest first. */
  const fetchTransactions = useServerFn(listTransactions);
  const { data: txData } = useQuery({
    queryKey: ["billing-transactions"],
    queryFn: () => fetchTransactions(),
    staleTime: 60_000,
  });
  const transactions = txData?.transactions ?? [];

  const toggleCancel = useServerFn(setCancelAtPeriodEnd);
  const [cancelBusy, setCancelBusy] = useState(false);
  const handleCancelToggle = async (cancel: boolean) => {
    setCancelBusy(true);
    try {
      const res = await toggleCancel({ data: { cancel } });
      if (!res.ok) {
        toast.error("We could not update your subscription. Please try again.");
        return;
      }
      toast.success(cancel ? "Your plan will end at the end of the period." : "Your subscription will renew again.");
      await refetchSubscription();
    } catch {
      toast.error("We could not update your subscription. Please try again.");
    } finally {
      setCancelBusy(false);
    }
  };

  const navigate = useNavigate();
  const [email, setEmail] = useState<string>("");
  const [displayName, setDisplayName] = useState("");
  const [density, setDensity] = useState<"comfortable" | "compact">("comfortable");
  const [defaultView, setDefaultView] = useState<"month" | "week" | "day" | "list">("month");
  const [notifEnabled, setNotifEnabled] = useState(true);
  const [leadTimes, setLeadTimes] = useState<number[]>([15]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [perm, setPerm] = useState<string>("default");
  const [newEmail, setNewEmail] = useState("");
  const [confirmEmail, setConfirmEmail] = useState("");
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailEditing, setEmailEditing] = useState(false);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      setEmail(data.user?.email ?? "");
      // Supabase keeps the requested address in new_email until it is confirmed,
      // so the pending state survives a page reload.
      setPendingEmail(((data.user as any)?.new_email as string | null) ?? null);
    });
    setPerm(getNotificationPermission());
  }, []);

  /**
   * Secure email change. Supabase does NOT change the address here: it mails a
   * confirmation link to the NEW address and keeps the session on the current
   * one until that link is clicked. Never write the address to profiles
   * directly — that would skip verification.
   */
  const changeEmail = async () => {
    const next = newEmail.trim().toLowerCase();
    const confirm = confirmEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next)) return toast.error("Enter a valid email address.");
    if (next !== confirm) return toast.error("The two email addresses do not match.");
    if (next === email.toLowerCase()) return toast.error("That is already your current email address.");
    setEmailBusy(true);
    try {
      const { error } = await supabase.auth.updateUser(
        { email: next },
        { emailRedirectTo: `${window.location.origin}/profile` },
      );
      // Supabase reports "already registered" here — surface its own message.
      if (error) return toast.error(error.message);
      setPendingEmail(next);
      setEmailEditing(false);
      setNewEmail("");
      setConfirmEmail("");
      toast.success(`Verification email sent to ${next}`);
    } catch (e) {
      toast.error(friendlyError(e, "Could not change the email address."));
    } finally {
      setEmailBusy(false);
    }
  };

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.display_name ?? "");
      setDensity(profile.default_density);
      setDefaultView(profile.default_view);
      setNotifEnabled(profile.notifications_enabled);
      setLeadTimes(profile.notification_lead_times?.length ? profile.notification_lead_times : [15]);
    }
  }, [profile]);

  const toggleLead = (v: number) => {
    setLeadTimes((prev) => {
      if (prev.includes(v)) return prev.filter((x) => x !== v);
      if (!multipleReminders) return [v];
      return [...prev, v].sort((a, b) => a - b);
    });
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    try {
      await updateProfile({
        display_name: displayName || null,
        default_density: density,
        default_view: defaultView,
        notifications_enabled: notifEnabled,
        notification_lead_times: leadTimes,
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } finally {
      setSaving(false);
    }
  };

  const enableBrowserNotifs = async () => {
    const r = await requestNotificationPermission();
    setPerm(r);
    if (r === "granted") toast.success("Browser notifications enabled");
    else if (r === "denied") toast.error("Blocked. Update site permissions in your browser.");
    else if (r === "unsupported") toast.error("This browser doesn't support notifications.");
  };

  const signOut = async () => {
    await signOutWithPushCleanup();
    navigate({ to: "/auth", replace: true });
  };

  const resetDemoData = async () => {
    const ok = window.confirm(
      `This will permanently delete ALL of your data:\n\n` +
      `• Events, reminders, revenues, expenses\n` +
      `• Transfers and purchases\n\n` +
      `Dashboard metrics will reset to zero. This cannot be undone.\n\n` +
      `Continue?`
    );
    if (!ok) return;
    setResetting(true);
    try {
      await deleteAllEvents();
      toast.success("Demo data reset. All metrics are back to zero.");
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to reset demo data");
    } finally {
      setResetting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen grid place-items-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-subtle">
      <header className="border-b bg-card/60 backdrop-blur-sm">
        <div className="max-w-2xl mx-auto flex items-center justify-between px-4 sm:px-6 h-16">
          <Link to="/" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors">
            <ArrowLeft className="h-4 w-4" />
            Back to agenda
          </Link>
          <Button variant="ghost" size="sm" onClick={signOut} className="text-destructive hover:bg-destructive/10">
            <LogOut className="h-4 w-4 mr-1.5" /> Sign out
          </Button>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 sm:px-6 py-8 space-y-6 animate-fade-in">
        <div>
          <h1 className="text-2xl font-semibold">Profile & preferences</h1>
          <p className="text-sm text-muted-foreground mt-1">Customize how your agenda opens.</p>
        </div>

        {isAdmin ? (
          <section className="rounded-2xl border border-primary/30 bg-primary/5 p-6 shadow-elegant flex items-start justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-primary" /> Platform owner account
              </h2>
              <p className="text-xs text-muted-foreground mt-1">
                Full access to every feature with no limits and no subscription required.
                Plans and billing only apply to customer accounts.
              </p>
            </div>
            <Button asChild size="sm" variant="outline" className="shrink-0">
              <Link to="/admin">Owner Console</Link>
            </Button>
          </section>
        ) : (
        <section className="rounded-2xl border bg-card p-6 shadow-elegant space-y-3">

          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-primary" /> Subscription
              </h2>
              <p className="text-xs text-muted-foreground mt-1">
                You are on the <span className="font-medium text-foreground">{PLANS[plan].name}</span> plan
                {subscription?.status && subscription.status !== "active" ? ` (${subscription.status})` : ""}.
                {isFree ? " Free includes 3 agendas and 100 events per month." : ""}
              </p>
              {isTrialing && (
                <p className="text-xs text-primary font-medium mt-1">
                  Pro trial — {trialDaysLeft} day{trialDaysLeft === 1 ? "" : "s"} left
                </p>
              )}
              {subscription?.current_period_end && (
                <p className="text-xs text-muted-foreground mt-1">
                  {subscription.cancel_at_period_end ? "Ends" : isTrialing ? "Trial ends" : "Renews"} on{" "}
                  {new Date(subscription.current_period_end).toLocaleDateString()}
                </p>
              )}
            </div>
            <div className="flex flex-col gap-2">
              <Button asChild size="sm" variant={isFree ? "default" : "outline"} className={isFree ? "bg-gradient-primary text-primary-foreground" : ""}>
                <Link to="/pricing">{isFree ? "Upgrade" : "View plans"}</Link>
              </Button>
              {canStartTrial && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={startTrial.isPending}
                  onClick={() =>
                    startTrial.mutate(undefined, {
                      onSuccess: () => toast.success("Your 7-day Pro trial has started"),
                      onError: (e) => toast.error(friendlyError(e, "Could not start the trial.")),
                    })
                  }
                >
                  {startTrial.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Start free trial"}
                </Button>
              )}
              {!isFree && !isTrialing && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={cancelBusy}
                  className="text-xs text-muted-foreground"
                  onClick={() => handleCancelToggle(!subscription?.cancel_at_period_end)}
                >
                  {cancelBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : subscription?.cancel_at_period_end ? (
                    "Resume subscription"
                  ) : (
                    "Cancel subscription"
                  )}
                </Button>
              )}
            </div>
          </div>

          {transactions.length > 0 && (
            <div className="border-t pt-3">
              <p className="text-xs font-medium mb-1.5">Payments</p>
              <ul className="space-y-1">
                {transactions.map((t: any) => (
                  <li key={t.id} className="flex items-center justify-between gap-3 text-[11px]">
                    <span className="text-muted-foreground truncate">
                      {new Date(t.occurred_at).toLocaleDateString()} · {t.description ?? "Subscription"}
                    </span>
                    <span className="flex items-center gap-2 shrink-0">
                      <span
                        className={cn(
                          "tabular-nums font-medium",
                          t.status === "failed" ? "text-destructive" : "text-foreground",
                        )}
                      >
                        {(t.amount_cents / 100).toFixed(2)} {t.currency}
                      </span>
                      {t.invoice_url && (
                        <a href={t.invoice_url} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                          Invoice
                        </a>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {history.length > 0 && (
            <div className="border-t pt-3">
              <p className="text-xs font-medium mb-1.5">Plan history</p>
              <ul className="space-y-1">
                {history.map((h) => (
                  <li key={h.id} className="flex justify-between text-[11px] text-muted-foreground">
                    <span>{h.event_type.replace(/_/g, " ")}{h.to_plan ? ` → ${h.to_plan}` : ""}</span>
                    <span className="tabular-nums">{new Date(h.created_at).toLocaleDateString()}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
        )}


        <form onSubmit={save} className="space-y-6 rounded-2xl border bg-card p-6 shadow-elegant">
          <div className="space-y-1.5">
            <Label htmlFor="account-email">Email</Label>
            <div className="flex gap-2">
              <Input id="account-email" type="email" value={email} readOnly disabled />
              <Button type="button" variant="outline" onClick={() => setEmailEditing((v) => !v)}>
                {emailEditing ? "Cancel" : "Change"}
              </Button>
            </div>
            {emailEditing && (
              <div className="space-y-2 pt-2">
                <Input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="New email address"
                  aria-label="New email address"
                />
                <Input
                  type="email"
                  value={confirmEmail}
                  onChange={(e) => setConfirmEmail(e.target.value)}
                  placeholder="Confirm new email address"
                  aria-label="Confirm new email address"
                />
                <Button type="button" disabled={emailBusy} onClick={changeEmail}>
                  {emailBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Send verification"}
                </Button>
              </div>
            )}
            {pendingEmail && (
              <p className="text-[11px] text-primary">
                Pending confirmation: {pendingEmail}. Click the link we sent there to finish the change.
              </p>
            )}
            <p className="text-[11px] text-muted-foreground">
              We send a verification link to the new address. Your current address stays active until
              that link is confirmed.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="display-name">Display name</Label>
            <Input id="display-name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Your name" />
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Default density</Label>
              <Select value={density} onValueChange={(v) => setDensity(v as typeof density)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="comfortable">Comfortable</SelectItem>
                  <SelectItem value="compact">Compact</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">Compact fits more events per cell.</p>
            </div>

            <div className="space-y-1.5">
              <Label>Default start view</Label>
              <Select value={defaultView} onValueChange={(v) => setDefaultView(v as typeof defaultView)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="month">Month</SelectItem>
                  <SelectItem value="week">Week</SelectItem>
                  <SelectItem value="day">Day</SelectItem>
                  <SelectItem value="list">List</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-3 pt-2 border-t">
            <div className="flex items-center justify-between">
              <div>
                <Label className="flex items-center gap-1.5">
                  <Bell className="h-4 w-4 text-primary" /> Notifications
                </Label>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Get reminders before your events, and alerts when items go overdue.
                </p>
              </div>
              <Switch checked={notifEnabled} onCheckedChange={setNotifEnabled} />
            </div>

            {notifEnabled && (
              <>
                <WebPushSettings />
                {perm !== "granted" && perm !== "unsupported" && (
                  <div className="flex items-center justify-between rounded-lg border bg-primary/5 px-3 py-2">
                    <span className="text-xs">
                      {perm === "denied"
                        ? "Browser notifications are blocked — update site permissions."
                        : "Allow browser notifications to get alerts in the background."}
                    </span>
                    {perm === "default" && (
                      <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={enableBrowserNotifs}>
                        Allow
                      </Button>
                    )}
                  </div>
                )}
                <div>
                  <Label className="text-xs text-muted-foreground">Remind me before each event</Label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-2">
                    {LEAD_TIME_OPTIONS.map((o) => {
                      const locked = !allowedLeads.includes(o.value);
                      return (
                        <label
                          key={o.value}
                          onClick={locked ? () => setGate("advanced_reminders") : undefined}
                          className={cn(
                            "flex items-center gap-2 rounded-md border bg-background px-3 py-2 cursor-pointer hover:bg-accent/40 transition-colors",
                            locked && "opacity-60",
                          )}
                        >
                          {locked ? (
                            <Lock className="h-3.5 w-3.5 text-muted-foreground" />
                          ) : (
                            <Checkbox
                              checked={leadTimes.includes(o.value)}
                              onCheckedChange={() => toggleLead(o.value)}
                            />
                          )}
                          <span className="text-xs">{o.label}</span>
                        </label>
                      );
                    })}
                  </div>
                  {leadTimes.length === 0 && (
                    <p className="text-[11px] text-warning mt-1.5">Pick at least one lead time, or reminders won't fire.</p>
                  )}
                  {!multipleReminders && (
                    <button
                      type="button"
                      onClick={() => setGate("advanced_reminders")}
                      className="text-[11px] text-primary hover:underline mt-1.5"
                    >
                      Free includes one reminder from 15 or 30 min — unlock 5 min to 1 day and multiple reminders
                    </button>
                  )}
                </div>
              </>
            )}
          </div>


          <div className="flex items-center justify-end gap-3 pt-2">
            {saved && (
              <span className="text-sm text-success inline-flex items-center gap-1">
                <Check className="h-4 w-4" /> Saved
              </span>
            )}
            <Button type="submit" disabled={saving} className="bg-gradient-primary text-primary-foreground">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save changes"}
            </Button>
          </div>
        </form>

        <div className="space-y-4 rounded-2xl border border-destructive/30 bg-destructive/5 p-6">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
            <div className="flex-1">
              <h2 className="text-sm font-semibold text-destructive">Danger zone</h2>
              <p className="text-xs text-muted-foreground mt-1">
                Wipes every event, reminder, revenue, expense, transfer and purchase on your account.
                Dashboard metrics (Revenues, Expenses, Net balance, Upcoming, Overdue) will return to zero.
              </p>
              <p className="text-xs text-muted-foreground mt-2 tabular-nums">
                Current items on file: <span className="font-semibold text-foreground">{events.length}</span>
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="destructive"
            onClick={resetDemoData}
            disabled={resetting}
            className="gap-1.5"
          >
            {resetting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
            Reset demo data
          </Button>
        </div>
      </main>

      <UpgradeDialog feature={gate} onOpenChange={(o) => !o && setGate(null)} />
    </div>
  );
}
