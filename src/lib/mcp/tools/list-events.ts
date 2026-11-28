import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser, unauthenticated } from "../supabase";

export default defineTool({
  name: "list_events",
  title: "List events",
  description: "List the signed-in user's events, optionally filtered by agenda, date range, type or status.",
  inputSchema: {
    agenda_id: z.string().optional().describe("Limit to one agenda id. Omit for all agendas (global)."),
    date_from: z.string().optional().describe("Inclusive start date, YYYY-MM-DD."),
    date_to: z.string().optional().describe("Inclusive end date, YYYY-MM-DD."),
    type: z.enum(["revenue", "expense", "transfer", "reminder", "purchase", "custom"]).optional(),
    status: z.enum(["pending", "completed"]).optional(),
    limit: z.number().int().optional().describe("Max rows to return (default 100, capped at 500)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ agenda_id, date_from, date_to, type, status, limit }, ctx) => {
    if (!ctx.isAuthenticated()) return unauthenticated();
    const supabase = supabaseForUser(ctx);
    let query = supabase
      .from("events")
      .select("id,agenda_id,title,description,date,time,amount,type,priority,status,created_at")
      .order("date", { ascending: true });
    if (agenda_id) query = query.eq("agenda_id", agenda_id);
    if (date_from) query = query.gte("date", date_from);
    if (date_to) query = query.lte("date", date_to);
    if (type) query = query.eq("type", type);
    if (status) query = query.eq("status", status);
    query = query.limit(Math.min(Math.max(limit ?? 100, 1), 500));
    const { data, error } = await query;
    if (error) return { content: [{ type: "text", text: error.message }], isError: true };
    return {
      content: [{ type: "text", text: JSON.stringify(data ?? []) }],
      structuredContent: { events: data ?? [] },
    };
  },
});
