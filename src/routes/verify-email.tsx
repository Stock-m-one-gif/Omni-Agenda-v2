import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { MailCheck, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { verifyAuthLink } from "@/lib/auth-link-client";
import { initialAuthLink, isUsableAuthLink } from "@/lib/auth-links";

export const Route = createFileRoute("/verify-email")({
  ssr: false,
  head: () => ({ meta: [{ title: "Verify email — OmniAgenda" }, { name: "referrer", content: "no-referrer" }] }),
  component: VerifyEmail,
});

function VerifyEmail() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const usable = isUsableAuthLink(initialAuthLink, "signup");
  const verify = async () => {
    setBusy(true);
    try {
      await verifyAuthLink("signup", "/verify-email");
      await navigate({ to: "/app", replace: true });
    } catch {
      setError("This confirmation link is invalid or expired. Request a new confirmation email.");
    } finally { setBusy(false); }
  };
  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-subtle px-4">
      <div className="w-full max-w-md rounded-2xl border bg-card shadow-elegant p-8 space-y-4">
        <MailCheck className="h-8 w-8 text-primary" />
        <h1 className="text-xl font-semibold">Verify your email</h1>
        <p className="text-sm text-muted-foreground">Confirm your email address to access your OmniAgenda account.</p>
        {usable && !error && <Button onClick={verify} disabled={busy} className="w-full bg-gradient-primary text-primary-foreground">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Confirm email"}
        </Button>}
        {(error || !usable) && <p role="alert" className="text-sm text-destructive">{error || "This confirmation link is invalid or expired. Request a new confirmation email."}</p>}
        <Link to="/auth" className="text-sm text-primary hover:underline">Back to sign in</Link>
      </div>
    </div>
  );
}
