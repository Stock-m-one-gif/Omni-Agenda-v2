import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { STAGING_ORIGIN, STAGING_WORKER, stagingWorkerConfig } from "./staging-worker.config.mjs";

const env = {
  VITE_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co",
  VITE_SUPABASE_PROJECT_ID: "abcdefghijklmnopqrst",
  VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_fixture",
  SUPABASE_SERVICE_ROLE_KEY: "never-copy-this-secret",
  BILLING_PROVIDER: "stripe",
  APP_ORIGIN: "https://eclipsemeta.com",
};
const config = stagingWorkerConfig(env);
assert.equal(config.name, STAGING_WORKER);
assert.equal(config.vars.APP_ORIGIN, STAGING_ORIGIN);
assert.equal(config.vars.BILLING_PROVIDER, "none");
assert.deepEqual(config.routes, []);
assert.equal(config.vars.SUPABASE_URL, env.VITE_SUPABASE_URL);
assert(!JSON.stringify(config).includes("never-copy-this-secret"));
assert.throws(() => stagingWorkerConfig({ ...env, VITE_SUPABASE_URL: "https://cbpvhavpdjewwvvryxyw.supabase.co" }));
assert.throws(() => stagingWorkerConfig({ ...env, VITE_SUPABASE_URL: "https://ttrmehebzythnexypppb.supabase.co", VITE_SUPABASE_PROJECT_ID: "ttrmehebzythnexypppb" }));
assert.throws(() => stagingWorkerConfig({ ...env, VITE_SUPABASE_PUBLISHABLE_KEY: "sb_secret_unsafe" }));
assert.throws(() => stagingWorkerConfig({ ...env, VITE_SUPABASE_PROJECT_ID: "wrong" }));
assert.throws(() => stagingWorkerConfig({}));
console.log("Staging Worker isolation guards passed");

if (process.argv.includes("--built")) {
  const built = JSON.parse(readFileSync(".output/server/wrangler.json", "utf8"));
  assert.equal(built.name, STAGING_WORKER);
  assert.deepEqual(built.routes, []);
  assert.deepEqual(built.vars, config.vars);
  assert.equal(built.assets.binding, "ASSETS");
  assert.equal(built.workers_dev, true);
  assert.equal(built.preview_urls, false);
  const bundle = readdirSync(".output/public/assets").filter((f) => f.endsWith(".js"))
    .map((f) => readFileSync(`.output/public/assets/${f}`, "utf8")).join("\n");
  assert(bundle.includes(env.VITE_SUPABASE_URL));
  assert(!bundle.includes("cbpvhavpdjewwvvryxyw.supabase.co"));
  console.log("Built Worker targets staging and the browser bundle uses its mock project");
}
