/**
 * Admin-only server endpoints for the OmniAgenda platform control center.
 *
 * Security model:
 *  - every function requires an authenticated user (requireSupabaseAuth)
 *  - the data itself comes from SECURITY DEFINER database functions that call
 *    public.assert_admin() internally, so a non-admin gets NOT_AUTHORIZED from
 *    the database even if this layer were bypassed
 *  - no service-role client is used, so RLS/authorization is never side-stepped
 *  - read-only: no admin function mutates billing or subscription state
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

export type Json = string | number | boolean | null | Json[] | { [k: string]: Json };

type Ctx = { supabase: unknown; userId: string };
type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: Json; error: { message: string } | null }> };

const asRpc = (client: unknown) => client as unknown as Rpc;

const call = async (context: Ctx, fn: string, args?: Record<string, unknown>) => {
  const { data, error } = await asRpc(context.supabase).rpc(fn, args ?? {});
  if (error) {
    if (/NOT_AUTHORIZED/.test(error.message)) {
      return { ok: false as const, code: "FORBIDDEN", data: null as Json };
    }
    console.error(`[admin] ${fn} failed`, error.message);
    return { ok: false as const, code: "ERROR", data: null as Json };
  }
  return { ok: true as const, code: null, data };
};

/**
 * Whether the signed-in user holds a PLATFORM role (owner/super admin).
 * Console access never depends on a customer subscription plan.
 */
export const adminStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const rpc = asRpc(context.supabase);
    const owner = await rpc.rpc("is_platform_owner", { _user_id: context.userId });
    const isPlatformOwner = owner.data === true;
    return { isAdmin: isPlatformOwner, isPlatformOwner };
  });

export const adminOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => call(context as Ctx, "admin_overview"));

const pageInput = z.object({
  search: z.string().max(120).optional(),
  plan: z.string().max(20).optional(),
  status: z.string().max(20).optional(),
  sort: z.string().max(20).optional(),
  limit: z.number().int().min(1).max(100).optional(),
  offset: z.number().int().min(0).max(100000).optional(),
});

export const adminListUsers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => pageInput.parse(d))
  .handler(async ({ data, context }) =>
    call(context as Ctx, "admin_list_users", {
      _search: data.search ?? null,
      _plan: data.plan ?? null,
      _status: data.status ?? null,
      _sort: data.sort ?? "created_desc",
      _limit: data.limit ?? 25,
      _offset: data.offset ?? 0,
    }),
  );

export const adminUserDetail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ userId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const res = await call(context as Ctx, "admin_user_detail", { _user_id: data.userId });
    if (res.ok) {
      await asRpc(context.supabase).rpc("admin_log_action", {
        _action: "view_user",
        _target_type: "user",
        _target_id: data.userId,
        _details: null,
      });
    }
    return res;
  });

export const adminListSubscriptions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => pageInput.parse(d))
  .handler(async ({ data, context }) =>
    call(context as Ctx, "admin_list_subscriptions", {
      _search: data.search ?? null,
      _plan: data.plan ?? null,
      _status: data.status ?? null,
      _limit: data.limit ?? 25,
      _offset: data.offset ?? 0,
    }),
  );

const paymentsInput = pageInput.extend({
  provider: z.string().max(30).optional(),
  from: z.string().max(10).optional(),
  to: z.string().max(10).optional(),
});

export const adminListPayments = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => paymentsInput.parse(d))
  .handler(async ({ data, context }) =>
    call(context as Ctx, "admin_list_payments", {
      _search: data.search ?? null,
      _status: data.status ?? null,
      _plan: data.plan ?? null,
      _provider: data.provider ?? null,
      _from: data.from || null,
      _to: data.to || null,
      _limit: data.limit ?? 25,
      _offset: data.offset ?? 0,
    }),
  );

export const adminListBusinessAccounts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => pageInput.parse(d))
  .handler(async ({ data, context }) =>
    call(context as Ctx, "admin_list_business_accounts", {
      _search: data.search ?? null,
      _limit: data.limit ?? 25,
      _offset: data.offset ?? 0,
    }),
  );

export const adminSystemActivity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({
      source: z.string().max(20).optional(),
      limit: z.number().int().min(1).max(100).optional(),
      offset: z.number().int().min(0).max(100000).optional(),
    }).parse(d),
  )
  .handler(async ({ data, context }) =>
    call(context as Ctx, "admin_system_activity", {
      _source: data.source ?? null,
      _limit: data.limit ?? 50,
      _offset: data.offset ?? 0,
    }),
  );

export const adminRevenueAnalytics = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ months: z.number().int().min(1).max(36).optional() }).parse(d))
  .handler(async ({ data, context }) =>
    call(context as Ctx, "admin_revenue_analytics", { _months: data.months ?? 12 }),
  );
