/** The callback link carries credentials; never log it or send it to analytics. */
export function parseAuthLink(url: string) {
  const parsed = new URL(url);
  const hash = new URLSearchParams(parsed.hash.replace(/^#/, ""));
  const get = (key: string) => hash.get(key) ?? parsed.searchParams.get(key);
  return {
    path: parsed.pathname,
    type: get("type"),
    tokenHash: get("token_hash"),
    accessToken: get("access_token"),
    error: get("error") !== null || get("error_code") !== null,
  };
}

// Capture before supabase-js automatically consumes an old-style callback hash.
export const initialAuthLink =
  typeof window !== "undefined" ? parseAuthLink(window.location.href) : null;

export function clearAuthLink() {
  if (typeof window !== "undefined")
    window.history.replaceState(window.history.state, "", window.location.pathname);
}

// Explicit token hashes and provider errors need not remain in browser history.
// Keep old access-token fragments until the SDK has consumed them.
if (initialAuthLink && ["/verify-email", "/reset-password"].includes(initialAuthLink.path)
    && (initialAuthLink.tokenHash || initialAuthLink.error) && !initialAuthLink.accessToken) clearAuthLink();

export function isUsableAuthLink(link: ReturnType<typeof parseAuthLink> | null, type: "signup" | "recovery") {
  return !!link && link.path === (type === "signup" ? "/verify-email" : "/reset-password")
    && link.type === type && !link.error && !!(link.tokenHash || link.accessToken);
}

export const MIN_NEW_PASSWORD_LENGTH = 8;
export const RECOVERY_SENT = "If an account exists for this email, a password recovery link will be sent. Check your inbox and spam folder.";
export const VERIFICATION_SENT = "Check your inbox and spam folder for a confirmation link. Confirm your email before signing in.";
