import { signOutWithPushCleanup } from "@/lib/web-push";
import { Search, Plus, Bell, DollarSign, TrendingDown, ArrowLeftRight, ShoppingBag, Calendar as CalIcon, Moon, Sun, User, LogOut, Settings, Menu } from "lucide-react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { supabase } from "@/integrations/supabase/client";
import type { EventType } from "@/lib/agenda-types";
import { NotificationCenter } from "./NotificationCenter";

interface Props {
  search: string;
  onSearch: (v: string) => void;
  onQuickCreate: (type: EventType) => void;
  dark: boolean;
  onToggleDark: () => void;
  onOpenMobileSidebar?: () => void;
}

export function TopBar({ search, onSearch, onQuickCreate, dark, onToggleDark, onOpenMobileSidebar }: Props) {
  const navigate = useNavigate();
  const signOut = async () => {
    await signOutWithPushCleanup();
    navigate({ to: "/auth", replace: true });
  };
  return (
    <header className="flex items-center gap-3 h-16 px-4 sm:px-6 max-sm:gap-1.5 max-sm:px-3 border-b bg-card/60 backdrop-blur-sm">
      {onOpenMobileSidebar && (
        <Button variant="ghost" size="icon" className="md:hidden" onClick={onOpenMobileSidebar} aria-label="Open menu">
          <Menu className="h-5 w-5" />
        </Button>
      )}
      <div className="relative flex-1 max-w-xl max-sm:min-w-0">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          placeholder="Search events across all agendas..."
          className="pl-9 h-10 bg-background/60"
        />
      </div>

      <div className="flex items-center gap-2 max-sm:gap-1">
        <Button variant="ghost" size="icon" onClick={onToggleDark} aria-label="Toggle theme">
          {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>

        <NotificationCenter />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button className="gap-2 bg-gradient-primary text-primary-foreground shadow-elegant hover:opacity-90">
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline">Quick Action</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>Create new</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => onQuickCreate("custom")}>
              <CalIcon className="h-4 w-4 mr-2" /> New Event
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onQuickCreate("reminder")}>
              <Bell className="h-4 w-4 mr-2 text-primary" /> New Reminder
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onQuickCreate("revenue")}>
              <DollarSign className="h-4 w-4 mr-2 text-success" /> New Revenue
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onQuickCreate("expense")}>
              <TrendingDown className="h-4 w-4 mr-2 text-destructive" /> New Expense
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onQuickCreate("transfer")}>
              <ArrowLeftRight className="h-4 w-4 mr-2 text-info" /> New Transfer
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onQuickCreate("purchase")}>
              <ShoppingBag className="h-4 w-4 mr-2 text-warning" /> New Purchase
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Account">
              <User className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuLabel>Account</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link to="/profile"><Settings className="h-4 w-4 mr-2" /> Profile & preferences</Link>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={signOut} className="text-destructive focus:text-destructive">
              <LogOut className="h-4 w-4 mr-2" /> Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
