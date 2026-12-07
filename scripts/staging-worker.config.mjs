/** Staging is deliberately separate from the existing production Worker. */
export const STAGING_WORKER = "omniagenda-staging";
export const STAGING_ORIGIN = "https://omniagenda-staging.omniagenda.workers.dev";
const PRODUCTION_REFS = new Set(["cbpvhavpdjewwvvryxyw", "ttrmehebzythnexypppb"]);

export function stagingWorkerConfig(env) {
  const url = env.VITE_SUPABASE_URL?.trim();
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
  const ref = url?.match(/^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/)?.[1];
  if (!ref || PRODUCTION_REFS.has(ref)) {
    throw new Error("Staging build requires a distinct hosted Supabase project URL.");
  }
  if (!key?.startsWith("sb_publishable_") || key.length <= "sb_publishable_".length) {
    throw new Error("Staging build requires a Supabase publishable key, never a secret key.");
  }
  if (env.VITE_SUPABASE_PROJECT_ID !== ref) {
    throw new Error("Staging Supabase project ID must match its URL.");
  }
  // Fixed worker name, public staging URL, no production domains/routes or payment credentials.
  return {
    name: STAGING_WORKER,
    workers_dev: true,
    preview_urls: false,
    routes: [],
    vars: {
      SUPABASE_URL: `https://${ref}.supabase.co`,
      SUPABASE_PUBLISHABLE_KEY: key,
      BILLING_PROVIDER: "none",
      APP_ORIGIN: STAGING_ORIGIN,
    },
  };
}
