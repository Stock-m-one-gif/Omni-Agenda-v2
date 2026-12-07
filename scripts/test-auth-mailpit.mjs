// Genuine Supabase Auth + local captured email; never contact a hosted project.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const status = JSON.parse(await readFile(process.argv[2] ?? "/tmp/omni-supabase-status.json", "utf8"));
const origin = "http://127.0.0.1:3100";
const api = status.API_URL;
const mail = "http://127.0.0.1:54324";
assert.equal(api, "http://127.0.0.1:54321", "Only the local disposable Supabase API is allowed");
const key = status.PUBLISHABLE_KEY ?? status.ANON_KEY;
assert(typeof key === "string" && key.length > 20, "Local public key missing");
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const client = () => createClient(api, key, options);
const auth = client();
const email = "auth-smoke-" + randomUUID() + "@example.invalid";
const oldPassword = "Original-smoke-password-2026!";
const newPassword = "Updated-smoke-password-2026!";
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
function checked(result, label) {
  if (result.error) throw new Error(label + ": " + (result.error.code ?? result.error.message));
  return result.data;
}
const used = new Set();
async function emailToken(subject, path, type) {
  for (let i = 0; i < 30; i++) {
    const response = await fetch(mail + "/api/v1/messages");
    assert(response.ok, "Mailpit list unavailable");
    const listed = await response.json();
    for (const message of listed.messages ?? []) {
      if (used.has(message.ID) || message.Subject !== subject || !message.To?.some(t => t.Address === email)) continue;
      const detail = await fetch(mail + "/api/v1/message/" + encodeURIComponent(message.ID));
      assert(detail.ok, "Captured email unavailable");
      const { HTML: html } = await detail.json();
      assert(typeof html === "string" && html.includes("OmniAgenda"), "Branded email template missing");
      const link = [...html.matchAll(/href=["']([^"']+)["']/gi)].map(m => m[1].replaceAll("&amp;", "&")).find(u => u.startsWith(origin + path + "#"));
      assert(link, "Expected exact callback route in delivered HTML");
      const url = new URL(link);
      assert.equal(url.origin, origin);
      assert.equal(url.pathname, path);
      const params = new URLSearchParams(url.hash.slice(1));
      assert.equal(params.get("type"), type);
      const tokenHash = params.get("token_hash");
      assert(tokenHash && !tokenHash.includes("{{"), "Missing rendered token hash");
      used.add(message.ID);
      return tokenHash;
    }
    await sleep(1000);
  }
  throw new Error("Expected captured email did not arrive: " + subject);
}
const signup = checked(await auth.auth.signUp({ email, password: oldPassword, options: { emailRedirectTo: origin + "/verify-email", data: { display_name: "Mailpit smoke" } } }), "Signup");
assert(signup.user && !signup.session, "Signup must wait for confirmation");
const denied = await auth.auth.signInWithPassword({ email, password: oldPassword });
assert.equal(denied.error?.code, "email_not_confirmed");
await emailToken("Confirm your OmniAgenda email", "/verify-email", "signup");
await sleep(2200);
checked(await auth.auth.resend({ type: "signup", email, options: { emailRedirectTo: origin + "/verify-email" } }), "Resend");
const confirmation = await emailToken("Confirm your OmniAgenda email", "/verify-email", "signup");
const outsider = client();
const verified = checked(await outsider.auth.verifyOtp({ token_hash: confirmation, type: "signup" }), "Cross-client email verification");
assert(verified.session && verified.user.email_confirmed_at, "Confirmation must create a verified session");
const profile = checked(await outsider.from("profiles").select("id,display_name").eq("id", verified.user.id).single(), "Profile provisioned by signup trigger");
assert.equal(profile.display_name, "Mailpit smoke");
assert((await client().auth.verifyOtp({ token_hash: confirmation, type: "signup" })).error, "Confirmation must not be reusable");
checked(await outsider.auth.signOut(), "Sign out before recovery");

await sleep(2200);
checked(await auth.auth.resetPasswordForEmail(email, { redirectTo: origin + "/reset-password" }), "Recovery request");
const recovery = await emailToken("Reset your OmniAgenda password", "/reset-password", "recovery");
const recoveryClient = client();
const recovered = checked(await recoveryClient.auth.verifyOtp({ token_hash: recovery, type: "recovery" }), "Verify recovery email");
assert.equal(recovered.user.id, signup.user.id);
checked(await recoveryClient.auth.updateUser({ password: newPassword }), "Reset password");
checked(await recoveryClient.auth.signOut(), "Sign out after reset");
assert((await client().auth.verifyOtp({ token_hash: recovery, type: "recovery" })).error, "Recovery must not be reusable");
assert((await client().auth.signInWithPassword({ email, password: oldPassword })).error, "Old password still works");
const current = checked(await client().auth.signInWithPassword({ email, password: newPassword }), "New password sign-in");
assert.equal(current.user.id, signup.user.id);
console.log("Real local Supabase Auth + Mailpit passed signup, resend, OTP verification, profile trigger, recovery, one-use links and new password.");
