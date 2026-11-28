import { useState } from "react";
import { Bell, Check, Trash2, BellOff, CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
  useNotifications,
  getNotificationPermission,
  requestNotificationPermission,
  hasBeenPrompted,
} from "@/lib/notifications";
import { toast } from "sonner";

const relative = (iso: string) => {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return `${d}d ago`;
};

export function NotificationCenter() {
  const { notifications, unreadCount, markRead, markAllRead, remove, clearAll } = useNotifications();
  const [open, setOpen] = useState(false);
  const perm = getNotificationPermission();

  const enableBrowser = async () => {
    const r = await requestNotificationPermission();
    if (r === "granted") toast.success("Browser notifications enabled");
    else if (r === "denied") toast.error("Notifications blocked. Enable them in your browser settings.");
    else if (r === "unsupported") toast.error("This browser doesn't support notifications.");
  };

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Notifications" className="relative">
          <Bell className="h-4 w-4" />
          {unreadCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 h-4 min-w-4 px-1 rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold flex items-center justify-center tabular-nums">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[22rem] p-0">
        <div className="flex items-center justify-between px-3 py-2.5 border-b">
          <div>
            <div className="text-sm font-semibold">Notifications</div>
            <div className="text-[11px] text-muted-foreground">
              {unreadCount > 0 ? `${unreadCount} unread` : "All caught up"}
            </div>
          </div>
          <div className="flex items-center gap-1">
            {notifications.some((n) => !n.read_at) && (
              <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => markAllRead()}>
                <CheckCheck className="h-3.5 w-3.5 mr-1" /> Mark all
              </Button>
            )}
            {notifications.length > 0 && (
              <Button variant="ghost" size="sm" className="h-7 text-xs text-destructive hover:text-destructive" onClick={() => clearAll()}>
                Clear
              </Button>
            )}
          </div>
        </div>

        {perm !== "granted" && perm !== "unsupported" && (
          <div className="px-3 py-2.5 border-b bg-primary/5 flex items-center gap-2">
            <BellOff className="h-4 w-4 text-primary shrink-0" />
            <div className="flex-1 text-xs">
              {perm === "denied"
                ? "Browser notifications are blocked. Update site permissions to re-enable."
                : "Enable browser notifications to get alerts even when this tab is in the background."}
            </div>
            {perm === "default" && (
              <Button size="sm" className="h-7 text-xs" onClick={enableBrowser}>
                Enable
              </Button>
            )}
          </div>
        )}

        <div className="max-h-[26rem] overflow-y-auto scrollbar-thin">
          {notifications.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <Bell className="h-8 w-8 text-muted-foreground/40 mx-auto mb-2" />
              <div className="text-sm text-muted-foreground">No notifications yet</div>
              <div className="text-xs text-muted-foreground mt-1">
                Reminders fire automatically before your events.
              </div>
            </div>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                className={cn(
                  "group flex items-start gap-2 px-3 py-2.5 border-b last:border-b-0 hover:bg-accent/40 transition-colors",
                  !n.read_at && "bg-primary/[0.04]",
                )}
              >
                <span
                  className={cn(
                    "mt-1.5 h-2 w-2 rounded-full shrink-0",
                    n.kind === "overdue" ? "bg-destructive" : n.kind === "upcoming" ? "bg-info" : "bg-primary",
                    n.read_at && "opacity-30",
                  )}
                />
                <div className="flex-1 min-w-0">
                  <div className={cn("text-sm font-medium truncate", n.read_at && "text-muted-foreground")}>
                    {n.title}
                  </div>
                  {n.body && (
                    <div className="text-xs text-muted-foreground line-clamp-2">{n.body}</div>
                  )}
                  <div className="text-[10px] text-muted-foreground mt-0.5 uppercase tracking-wide">
                    {n.kind} · {relative(n.created_at)}
                  </div>
                </div>
                <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5 shrink-0">
                  {!n.read_at && (
                    <button
                      onClick={() => markRead(n.id)}
                      aria-label="Mark read"
                      className="h-6 w-6 rounded-md flex items-center justify-center hover:bg-accent"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    onClick={() => remove(n.id)}
                    aria-label="Delete"
                    className="h-6 w-6 rounded-md flex items-center justify-center hover:bg-destructive/15 hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** First-visit permission nudge. Renders nothing; just triggers the prompt once. */
export function NotificationPermissionPrimer() {
  if (typeof window === "undefined") return null;
  if (hasBeenPrompted()) return null;
  const perm = getNotificationPermission();
  if (perm !== "default") return null;
  // Defer to avoid blocking initial paint.
  setTimeout(() => {
    requestNotificationPermission().then((r) => {
      if (r === "granted") toast.success("Notifications enabled");
    });
  }, 1500);
  return null;
}
