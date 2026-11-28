import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser, unauthenticated } from "../supabase";

export default defineTool({
  name: "create_event",
  title: "Create event",
  description: "Add an event (task, reminder, revenue, expense...) to one of the signed-in user's agendas.",
  inputSchema: {
    agenda_id: z.string().describe("Target agenda id, from list_agendas."),
    title: z.string().trim().describe("Event title."),
    date: z.string().describe("Local calendar date, YYYY-MM-DD (no timezone conversion)."),
    time: z.string().optional().describe("Optional time, HH:mm."),
    description: z.string().optional(),
    amount: z.number().optional().describe("Amount for financial events."),
    type: z.enum(["revenue", "expense", "transfer", "reminder", "purchase", "custom"]).optional(),
    priority: z.enum(["low", "medium", "high"]).optional(),
    status: z.enum(["pending", "completed"]).optional(),
  },
  annotations: { readOnlyHint: false, openWorldHint: false },
  handler: async (input, ctx) => {
    if (!ctx.isAuthenticated()) return unauthenticated();
    if (!input.title || !input.date || !input.agenda_id)
      return { content: [{ type: "text", text: "agenda_id, title and date are required" }], isError: true };
    const supabase = supabaseForUser(ctx);
    const { data, error } = await supabase
      .from("events")
      .insert({
        user_id: ctx.getUserId(),
        agenda_id: input.agenda_id,
        title: input.title,
        description: input.description ?? null,
        date: input.date,
        time: input.time ?? null,
        amount: input.amount ?? null,
        type: input.type ?? "custom",
        priority: input.priority ?? "medium",
        status: input.status ?? "pending",
      })
      .select()
      .single();
    if (error) return { content: [{ type: "text", text: error.message }], isError: true };
    return { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: { event: data } };
  },
});
