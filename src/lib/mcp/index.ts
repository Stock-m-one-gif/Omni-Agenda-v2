import { auth, defineMcp } from "@lovable.dev/mcp-js";
import listAgendas from "./tools/list-agendas";
import createAgenda from "./tools/create-agenda";
import listEvents from "./tools/list-events";
import createEvent from "./tools/create-event";
import updateEvent from "./tools/update-event";
import deleteEvent from "./tools/delete-event";

const projectRef = import.meta.env['VITE_SUPABASE_PROJECT_ID'] ?? "project-ref-unset";

export default defineMcp({
  name: "omni-agenda",
  title: "Omni Agenda",
  version: "0.1.0",
  instructions:
    "Tools for Omni Agenda, a multi-calendar planner. Use list_agendas to discover the user's calendars, then list_events to read their schedule (dates are plain local YYYY-MM-DD strings). Use create_event, update_event and delete_event to manage entries, including financial ones (revenue, expense, purchase, transfer).",
  auth: auth.oauth.issuer({
    issuer: `https://${projectRef}.supabase.co/auth/v1`,
    acceptedAudiences: "authenticated",
  }),
  tools: [listAgendas, createAgenda, listEvents, createEvent, updateEvent, deleteEvent],
});
