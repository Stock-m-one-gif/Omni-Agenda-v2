/**
 * Promo codes — customer validation/redemption plus platform-owner management.
 *
 * All rules (active, window, usage caps, per-user caps, new-users-only, plan
 * match) are enforced by SECURITY DEFINER database functions, so the frontend
 * can never grant a discount on its own.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: any; error: { message: string } | null }> };
const asRpc = (c: unknown) => c as unknown as Rpc;

const planSchema = z.enum(["free", "pro", "business"]);
const codeSchema = z.string().trim().min(2).max(40);

export const validatePromoCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ code: codeSchema, plan: planSchema }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: res, error } = await asRpc(context.supabase).rpc("validate_promo_code", {
      _code: data.code,
      _plan: data.plan,
    });
    if (error) return { valid: false, reason: "ERROR" };
    return res as { valid: boolean; reason?: string };
  });

export const redeemPromoCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ code: codeSchema, plan: planSchema, amountCents: z.number().int().min(0).max(10_000_000).optional() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: res, error } = await asRpc(context.supabase).rpc("redeem_promo_code", {
      _code: data.code,
      _plan: data.plan,
      _amount_cents: data.amountCents ?? 0,
    });
    if (error) return { valid: false, reason: "ERROR" };
    return res as { valid: boolean; reason?: string; discount_cents?: number };
  });

/* ------------------------- platform owner only ------------------------- */

export const adminListPromoCodes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ search: z.string().max(80).optional(), limit: z.number().int().min(1).max(100).optional(), offset: z.number().int().min(0).optional() }).parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    const { data: res, error } = await asRpc(context.supabase).rpc("admin_list_promo_codes", {
      _search: data.search ?? null,
      _limit: data.limit ?? 50,
      _offset: data.offset ?? 0,
    });
    if (error) return { ok: false as const, code: /NOT_AUTHORIZED/.test(error.message) ? "FORBIDDEN" : "ERROR", data: null };
    return { ok: true as const, code: null, data: res };
  });

const upsertSchema = z.object({
  id: z.string().uuid().optional(),
  code: codeSchema,
  description: z.string().max(200).optional(),
  target_plan: planSchema.default("pro"),
  discount_type: z.enum(["percent", "fixed"]).default("percent"),
  discount_value: z.number().min(0).max(100000),
  duration_months: z.number().int().min(1).max(60).nullable().optional(),
  starts_at: z.string().optional(),
  expires_at: z.string().optional(),
  max_uses: z.number().int().min(1).max(1_000_000).nullable().optional(),
  max_uses_per_user: z.number().int().min(1).max(100).default(1),
  new_users_only: z.boolean().default(false),
  active: z.boolean().default(true),
});

export type PromoUpsertInput = z.infer<typeof upsertSchema>;

export const adminSavePromoCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => upsertSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { data: res, error } = await asRpc(context.supabase).rpc("admin_upsert_promo_code", {
      _payload: data,
    });
    if (error) return { ok: false as const, code: /NOT_AUTHORIZED/.test(error.message) ? "FORBIDDEN" : "ERROR", data: null };
    return { ok: true as const, code: null, data: res };
  });

export const adminTogglePromoCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), active: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await asRpc(context.supabase).rpc("admin_set_promo_active", { _id: data.id, _active: data.active });
    return { ok: !error };
  });

export const adminDeletePromoCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await asRpc(context.supabase).rpc("admin_delete_promo_code", { _id: data.id });
    return { ok: !error };
  });

export const adminPromoRedemptions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: res, error } = await asRpc(context.supabase).rpc("admin_promo_redemptions", { _promo_id: data.id });
    if (error) return { ok: false as const, data: null };
    return { ok: true as const, data: res };
  });
