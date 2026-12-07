import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { billingQuantity, getBillingProvider, stripePricePlan } from "../src/lib/billing/provider.server.ts";

Object.assign(process.env, {
  STRIPE_SECRET_KEY: "sk_test_mock",
  STRIPE_WEBHOOK_SECRET: "whsec_mock",
  STRIPE_PRICE_BUSINESS_MONTHLY: "price_business",
  STRIPE_PRICE_PRO_MONTHLY: "price_pro",
  STRIPE_PORTAL_CONFIGURATION_ID: "bpc_mock",
  BILLING_PROVIDER: "stripe",
});
const provider = getBillingProvider();
assert.equal(billingQuantity("business", 5), 5);
assert.equal(billingQuantity("pro", 5), 1);
for (const invalid of [0, 26, 1.5, NaN]) assert.throws(() => billingQuantity("business", invalid));
assert.deepEqual(stripePricePlan("price_business"), { plan: "business", cycle: "monthly" });
assert.equal(stripePricePlan("unexpected_price"), null);

const calls = [];
const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  calls.push({ url, method: options.method, params: new URLSearchParams(options.body) });
  return Response.json(url.endsWith("/subscriptions/sub_mock")
    ? { id: "sub_mock", customer: "cus_mock", items: { data: [{ id: "si_mock", quantity: 5 }] } }
    : { url: "https://stripe.example/confirmed" });
};
try {
  const base = { userId: "user_mock", email: null, cycle: "monthly", customerId: null,
    successUrl: "https://example.com/success", cancelUrl: "https://example.com/cancel", seats: 5 };
  await provider.createCheckout({ ...base, plan: "business" });
  assert.equal(calls.at(-1).params.get("line_items[0][quantity]"), "5");
  await provider.createCheckout({ ...base, plan: "pro" });
  assert.equal(calls.at(-1).params.get("line_items[0][quantity]"), "1");
  await provider.changePlan("sub_mock", "cus_mock", "business", "monthly", 7, base.successUrl);
  const portal = calls.at(-1);
  assert.match(portal.url, /billing_portal\/sessions$/);
  assert.equal(portal.params.get("flow_data[type]"), "subscription_update_confirm");
  assert.equal(portal.params.get("flow_data[subscription_update_confirm][items][0][quantity]"), "7");
  await assert.rejects(provider.changePlan("sub_mock", "cus_wrong", "business", "monthly", 7, base.successUrl));
  assert.equal((await provider.readSubscription("sub_mock")).id, "sub_mock");
} finally { globalThis.fetch = originalFetch; }

const raw = JSON.stringify({ id: "evt_mock", type: "customer.subscription.updated" });
const now = Math.floor(Date.now() / 1000);
const signed = (timestamp, body = raw) => createHmac("sha256", "whsec_mock").update(`${timestamp}.${body}`).digest("hex");
const headers = (timestamp, signature) => new Headers({ "stripe-signature": `t=${timestamp},v1=${signature}` });
assert.equal(provider.verifyWebhook(raw, headers(now, signed(now)))?.id, "evt_mock");
assert.equal(provider.verifyWebhook(raw, new Headers({ "stripe-signature": `t=${now},v1=${signed(now)},v1=${"0".repeat(64)}` }))?.id, "evt_mock");
assert.equal(provider.verifyWebhook(raw, headers(now - 600, signed(now - 600))), null);
assert.equal(provider.verifyWebhook(raw, headers("NaN", signed("NaN"))), null);
assert.equal(provider.verifyWebhook(raw + " ", headers(now, signed(now))), null);
assert.equal(provider.verifyWebhook("invalid json", headers(now, signed(now, "invalid json"))), null);
console.log("Billing tests passed: quantities, price mapping, hosted confirmation, ownership and signatures.");
