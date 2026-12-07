
import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { MIN_NEW_PASSWORD_LENGTH, RECOVERY_SENT, VERIFICATION_SENT } from "@/lib/auth-links";
import { logActivity } from "@/lib/activity-log";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CalendarDays, Loader2 } from "lucide-react";
import { BRAND_NAME, pageTitle } from "@/lib/brand";

export const Route = createFileRoute("/auth")({
  ssr: false,
  head: () => ({
    meta: [
      { title: pageTitle("Sign in") },
      { name: "description", content: "Sign in or create an account to manage your agendas." },
      { property: "og:title", content: pageTitle("Sign in") },
      { property: "og:description", content: "Sign in or create an account to manage your agendas." },
      { property: "og:url", content: "https://nsmafr.lovable.app/auth" },
    ],
    links: [{ rel: "canonical", href: "https://nsmafr.lovable.app/auth" }],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"signin" | "signup" | "forgot" | "verify">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data.user?.email_confirmed_at) navigate({ to: "/app", replace: true });
    });
  }, [navigate]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setLoading(true);

    try {
      const normalizedEmail = email.trim().toLowerCase();
      if (mode === "forgot") {
        const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
          redirectTo: `${window.location.origin}/reset-password`,
        });

        if (error) throw error;

        setMessage(RECOVERY_SENT);
        return;
      }

      if (mode === "verify") {
        const { error } = await supabase.auth.resend({
          type: "signup",
          email: normalizedEmail,
          options: { emailRedirectTo: `${window.location.origin}/verify-email` },
        });
        if (error) throw error;
        setMessage(VERIFICATION_SENT);
        return;
      }
      if (mode === "signup") {
        if (password.length < MIN_NEW_PASSWORD_LENGTH) {
          setError(`Use at least ${MIN_NEW_PASSWORD_LENGTH} characters.`);
          return;
        }
        const { data, error } = await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/verify-email`,
            data: { display_name: displayName.trim() || normalizedEmail.split("@")[0] },
          },
        });
        if (error) {
          // Avoid disclosing whether a submitted address is registered.
          if (error.code !== "user_already_exists" && error.code !== "email_exists") throw error;
        }
        // Hosted Auth must enforce Confirm email. If it is accidentally disabled,
        // do not pretend that email ownership was proved by this registration.
        if (data.session) await supabase.auth.signOut({ scope: "local" });
        setPassword("");
        setMode("verify");
        setMessage(VERIFICATION_SENT);
        return;
      }
      const { data, error } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });
      if (error) {
        if (error.code === "email_not_confirmed") {
          setMode("verify");
          setPassword("");
          setMessage(VERIFICATION_SENT);
          return;
        }
        throw error;
      }
      if (!data.user?.email_confirmed_at) {
        await supabase.auth.signOut({ scope: "local" });
        setMode("verify");
        setPassword("");
        setMessage(VERIFICATION_SENT);
        return;
      }
      // Activity logging must never prevent a valid login.
      void logActivity({
        action: "login",
        category: "auth",
        title: "Signed in",
        description: normalizedEmail,
      }).catch(() => {});
      navigate({ to: "/app", replace: true });
    } catch (err: any) {
      setError(err.code === "over_email_send_rate_limit" || err.status === 429
        ? "Too many requests. Please wait before trying again."
        : mode === "signin" ? "Unable to sign in. Check your email and password."
        : "Unable to complete this request. Please try again later.");
    } finally {
      setLoading(false);
    }
  };

  const changeMode = (nextMode: "signin" | "signup" | "forgot" | "verify") => {
    setMode(nextMode);
    setError(null);
    setMessage(null);
    setPassword("");
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-subtle px-4">
      <div className="w-full max-w-md rounded-2xl border bg-card shadow-elegant p-8 animate-fade-in">
        <Link to="/" className="flex items-center gap-2 mb-6">
          <div className="h-10 w-10 rounded-xl bg-gradient-primary grid place-items-center text-primary-foreground">
            <CalendarDays className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-semibold leading-tight">{BRAND_NAME}</h1>
            <p className="text-xs text-muted-foreground">Multi-calendar management</p>
          </div>
        </Link>

        <h2 className="text-xl font-semibold mb-1">
          {mode === "signin"
            ? "Welcome back"
            : mode === "signup"
              ? "Create your account"
              : mode === "verify" ? "Verify your email" : "Reset your password"}
        </h2>

        <p className="text-sm text-muted-foreground mb-6">
          {mode === "signin"
            ? "Sign in to access your agendas."
            : mode === "signup"
              ? "Start organizing your calendars in seconds."
              : mode === "verify" ? "Confirm your email address or request a new confirmation link." : "Enter your email and we'll send you a password recovery link."}
        </p>

        <form onSubmit={submit} className="space-y-4">
          {mode === "signup" && (
            <div className="space-y-1.5">
              <Label htmlFor="name">Display name</Label>
              <Input
                id="name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Alex"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
          </div>

          {(mode === "signup" || mode === "signin") && (
            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                required
                minLength={mode === "signup" ? MIN_NEW_PASSWORD_LENGTH : undefined}
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
            </div>
          )}

          {mode === "signin" && (
            <div className="text-right">
              <button
                type="button"
                onClick={() => changeMode("forgot")}
                className="text-sm text-primary hover:underline"
              >
                Forgot password?
              </button>
              <button type="button" onClick={() => changeMode("verify")} className="ml-3 text-sm text-primary hover:underline">Resend verification</button>
            </div>
          )}

          {error && (
            <div role="alert" className="text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-md px-3 py-2">
              {error}
            </div>
          )}

          {message && (
            <div role="status" className="text-sm text-green-700 bg-green-500/10 border border-green-500/20 rounded-md px-3 py-2">
              {message}
            </div>
          )}

          <Button
            type="submit"
            disabled={loading}
            className="w-full bg-gradient-primary text-primary-foreground"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : mode === "signin" ? (
              "Sign in"
            ) : mode === "signup" ? (
              "Create account"
            ) : (
              mode === "verify" ? "Resend confirmation email" : "Send recovery email"
            )}
          </Button>
        </form>

        <p className="text-sm text-center text-muted-foreground mt-6">
          {mode === "signin" ? (
            <>
              Don't have an account?{" "}
              <button
                type="button"
                onClick={() => changeMode("signup")}
                className="text-primary hover:underline"
              >
                Sign up
              </button>
            </>
          ) : mode === "signup" ? (
            <>
              Already have an account?{" "}
              <button
                type="button"
                onClick={() => changeMode("signin")}
                className="text-primary hover:underline"
              >
                Sign in
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => changeMode("signin")}
              className="text-primary hover:underline"
            >
              Back to sign in
            </button>
          )}
        </p>
      </div>
    </div>
  );
}
