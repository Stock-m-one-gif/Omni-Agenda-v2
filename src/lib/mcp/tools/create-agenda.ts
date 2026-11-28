import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser, unauthenticated } from "../supabase";

export default defineTool({
  name: "create_agenda",
  title: "Create agenda",
  description: "Create a new calendar/agenda (e.g. Home, Work) for the signed-in user.",
  inputSchema: {
    name: z.string().trim().describe("Agenda name, e.g. 'Work'."),
    description: z.string().optional().describe("Optional short description."),
    color: z.string().optional().describe("Hex color such as #8b5cf6."),
    icon: z.string().optional().describe("Lucide icon name such as Home or Briefcase."),
  },
  annotations: { readOnlyHint: false, openWorldHint: false },
  handler: async ({ name, description, color, icon }, ctx) => {
    if (!ctx.isAuthenticated()) return unauthenticated();
    if (!name) return { content: [{ type: "text", text: "name is required" }], isError: true };
    const supabase = supabaseForUser(ctx);
    const { data, error } = await supabase
      .from("agendas")
      .insert({
        user_id: ctx.getUserId(),
        name,
        description: description ?? null,
        color: color ?? "#8b5cf6",
        icon: icon ?? "Calendar",
      })
      .select()
      .single();
    if (error) return { content: [{ type: "text", text: error.message }], isError: true };
    return { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: { agenda: data } };
  },
});
