import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser, unauthenticated } from "../supabase";

export default defineTool({
  name: "update_event",
  title: "Update event",
  description: "Update fields of an existing event owned by the signed-in user (e.g. mark it completed, move its date).",
  inputSchema: {
    id: z.string().describe("Event id."),
    title: z.string().optional(),
    description: z.string().optional(),
    date: z.string().optional().describe("YYYY-MM-DD."),
    time: z.string().optional().describe("HH:mm."),
    amount: z.number().optional(),
    agenda_id: z.string().optional(),
    type: z.enum(["revenue", "expense", "transfer", "reminder", "purchase", "custom"]).optional(),
    priority: z.enum(["low", "medium", "high"]).optional(),
    status: z.enum(["pending", "completed"]).optional(),
  },
  annotations: { readOnlyHint: false, openWorldHint: false },
  handler: async ({ id, ...fields }, ctx) => {
    if (!ctx.isAuthenticated()) return unauthenticated();
    if (!id) return { content: [{ type: "text", text: "id is required" }], isError: true };
    const patch = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
    if (Object.keys(patch).length === 0)
      return { content: [{ type: "text", text: "No fields to update" }], isError: true };
    const supabase = supabaseForUser(ctx);
    const { data, error } = await supabase.from("events").update(patch).eq("id", id).select().single();
    if (error) return { content: [{ type: "text", text: error.message }], isError: true };
    return { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: { event: data } };
  },
});
