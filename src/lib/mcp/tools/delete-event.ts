import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser, unauthenticated } from "../supabase";

export default defineTool({
  name: "delete_event",
  title: "Delete event",
  description: "Permanently delete one event owned by the signed-in user.",
  inputSchema: { id: z.string().describe("Event id to delete.") },
  annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  handler: async ({ id }, ctx) => {
    if (!ctx.isAuthenticated()) return unauthenticated();
    if (!id) return { content: [{ type: "text", text: "id is required" }], isError: true };
    const supabase = supabaseForUser(ctx);
    const { error } = await supabase.from("events").delete().eq("id", id);
    if (error) return { content: [{ type: "text", text: error.message }], isError: true };
    return { content: [{ type: "text", text: `Deleted event ${id}` }], structuredContent: { id, deleted: true } };
  },
});
