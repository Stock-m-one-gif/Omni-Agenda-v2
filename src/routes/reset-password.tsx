
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { initialAuthLink, isUsableAuthLink, MIN_NEW_PASSWORD_LENGTH } from "@/lib/auth-links";
import { verifyAuthLink } from "@/lib/auth-link-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, LockKeyhole } from "lucide-react";

export const Route = createFileRoute("/reset-password")({
  ssr: false,
  head: () => ({ meta: [{ title: "Reset password — OmniAgenda" }, { name: "referrer", content: "no-referrer" }] }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [recoveryUser, setRecoveryUser] = useState<string | null>(null);
  const usable = isUsableAuthLink(initialAuthLink, "recovery");
  const verify = async () => {
    setLoading(true);
    try {
      setRecoveryUser(await verifyAuthLink("recovery", "/reset-password"));
    } catch {
      setError("This recovery link is invalid or expired. Request a new password recovery email.");
    } finally { setLoading(false); }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);

    if (!recoveryUser) return;
    if (password.length < MIN_NEW_PASSWORD_LENGTH) {
      setError(`Password must contain at least ${MIN_NEW_PASSWORD_LENGTH} characters.`);
      return;
    }

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);

    try {
      const { data } = await supabase.auth.getUser();
      if (data.user?.id !== recoveryUser) throw new Error("Your recovery session has changed. Request a fresh email.");
      const { error } = await supabase.auth.updateUser({
        password,
      });

      if (error) throw error;

      setRecoveryUser(null);
      setPassword("");
      setConfirmPassword("");
      const { error: logoutError } = await supabase.auth.signOut();
      if (logoutError) {
        await supabase.auth.signOut({ scope: "local" });
        setError("Password updated, but sign-out could not be confirmed. Close this session and sign in again.");
      } else {
        setMessage("Your password has been updated. Sign in with your new password.");
      }
    } catch (err: any) {
      setError(err.message ?? "Could not update your password.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-subtle px-4">
      <div className="w-full max-w-md rounded-2xl border bg-card shadow-elegant p-8">
        <div className="flex items-center gap-2 mb-6">
          <LockKeyhole className="h-6 w-6 text-primary" />
          <h1 className="font-semibold text-xl">Create a new password</h1>
        </div>

        <p className="text-sm text-muted-foreground mb-6">
          Choose a new password for your OmniAgenda account.
        </p>

        {!recoveryUser ? (
          <div className="space-y-4">
            {message ? <p role="status" className="text-sm text-primary">{message}</p> : usable && !error ? (
              <Button onClick={verify} disabled={loading} className="w-full bg-gradient-primary text-primary-foreground">
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Continue password recovery"}
              </Button>
            ) : (
              <p role="alert" className="text-sm text-destructive">{error || message || "This recovery link is invalid or expired. Request a new password recovery email."}</p>
            )}
            <Link to="/auth" className="text-sm text-primary hover:underline">Back to sign in</Link>
          </div>
        ) : <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="password">New password</Label>
            <Input
              id="password"
              type="password"
              required
              minLength={MIN_NEW_PASSWORD_LENGTH}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="confirmPassword">Confirm new password</Label>
            <Input
              id="confirmPassword"
              type="password"
              required
              minLength={MIN_NEW_PASSWORD_LENGTH}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Repeat your new password"
            />
          </div>

          {error && (
            <div role="alert" className="text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-md px-3 py-2">
              {error}
            </div>
          )}

          {message && (
            <div className="text-sm text-green-700 bg-green-500/10 border border-green-500/20 rounded-md px-3 py-2">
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
            ) : (
              "Update password"
            )}
          </Button>
        </form>}
      </div>
    </div>
  );
}
