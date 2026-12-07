import { supabase } from "@/integrations/supabase/client";

const ACTIVE_KEY = "omni_web_push_active";
let registration: ServiceWorkerRegistration | undefined;
let publicKey: string | undefined;
const supported = () => typeof window !== "undefined" && window.isSecureContext &&
  "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

async function call(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke("web-push", { body });
  if (error || !data) throw new Error("Background push service unavailable. Try again later.");
  return data;
}
export function webPushActive() {
  try { return localStorage.getItem(ACTIVE_KEY) === "1" && Notification.permission === "granted"; }
  catch { return false; }
}
function remember(active: boolean) { try { localStorage.setItem(ACTIVE_KEY, active ? "1" : "0"); } catch {} }
const keyBytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g,"+").replace(/_/g,"/") + "=".repeat((4-key.length%4)%4)), c=>c.charCodeAt(0));
export type PushState = "unsupported" | "blocked" | "ready" | "active" | "unavailable";
export async function prepareWebPush(): Promise<PushState> {
  if (!supported()) return "unsupported";
  if (Notification.permission === "denied") { remember(false); return "blocked"; }
  try {
    await navigator.serviceWorker.register("/omni-push-sw.js", {scope:"/"});
    registration = await navigator.serviceWorker.ready;
    const data = await call({action:"config"});
    publicKey=data.publicKey;
    if (!publicKey) return "unavailable";
    const sub=await registration.pushManager.getSubscription();
    if (sub) {
      const s=await call({action:"status",endpoint:sub.endpoint});
      remember(!!s.active);
      if(s.active && Notification.permission==="granted") return "active";
      // A subscription from a previous sign-in must not be reused by another account.
      await sub.unsubscribe();
    }
    remember(false);
    return "ready";
  } catch { remember(false); return "unavailable"; }
}
/** Called directly from the user's click so the browser can grant notification permission. */
export async function enableWebPush(): Promise<void> {
  if (!registration || !publicKey) throw new Error("Background push is not ready. Reload and try again.");
  const sub = await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:keyBytes(publicKey)});
  const keys=sub.toJSON().keys;
  if (!keys?.p256dh || !keys.auth) { await sub.unsubscribe(); throw new Error("Device setup failed."); }
  try {
    await call({action:"subscribe",endpoint:sub.endpoint,p256dh:keys.p256dh,auth:keys.auth});
    remember(true);
  } catch (error) { await sub.unsubscribe(); remember(false); throw error; }
}
export async function disableWebPush() {
  remember(false);
  if (!supported()) return;
  const reg=registration ?? await navigator.serviceWorker.getRegistration("/");
  const sub=await reg?.pushManager.getSubscription();
  if (!sub) return;
  // Browser unsubscribe is the safety net even when server removal is unavailable.
  try { await call({action:"unsubscribe",endpoint:sub.endpoint}); }
  finally { await sub.unsubscribe(); }
}
export async function queueWebPushTest() {
  const sub=await registration?.pushManager.getSubscription();
  if (!sub) throw new Error("Enable background notifications first.");
  await call({action:"test",endpoint:sub.endpoint});
}
export async function signOutWithPushCleanup() {
  try { await disableWebPush(); } catch { /* expired/offline subscription is invalidated locally */ }
  return supabase.auth.signOut();
}
