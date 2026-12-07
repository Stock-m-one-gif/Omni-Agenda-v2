import { supabase } from "@/integrations/supabase/client";
import { clearAuthLink, initialAuthLink, isUsableAuthLink } from "./auth-links";

/**
 * Explicit email links use a token hash and a human confirmation click.
 * Legacy Supabase ConfirmationURL links arrive with an access token already
 * established by GoTrue. Never accept an unrelated existing browser session.
 */
export async function verifyAuthLink(type: "signup" | "recovery", path: string) {
  const link = initialAuthLink;
  if (!link || link.path !== path || !isUsableAuthLink(link, type))
    throw new Error("Invalid or expired link. Please request a fresh email.");

  try {
    if (link.tokenHash) {
      const { data, error } = await supabase.auth.verifyOtp({
        token_hash: link.tokenHash,
        type,
      });
      if (error || !data.session || !data.user)
        throw new Error("Invalid or expired link. Please request a fresh email.");
      if (!data.user.email_confirmed_at)
        throw new Error("Email verification is incomplete.");
      return data.user.id;
    }

    if (!link.accessToken) throw new Error("Invalid or expired link. Please request a fresh email.");
    const { data: sessionData } = await supabase.auth.getSession();
    if (sessionData.session?.access_token !== link.accessToken)
      throw new Error("Invalid or expired link. Please request a fresh email.");
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user?.email_confirmed_at || data.user.id !== sessionData.session.user.id)
      throw new Error("Invalid or expired link. Please request a fresh email.");
    return data.user.id;
  } finally {
    clearAuthLink();
    // Do not retain callback credentials after the sole attempt.
    link.tokenHash = null;
    link.accessToken = null;
  }
}
