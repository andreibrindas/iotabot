import type { ChatCompletionTool } from "openai/resources/chat/completions";
import { registerDomain } from "./domains";

export const calendarToolSchemas: ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "calendar_get_calendars",
      description: "Get all available calendar names from Apple Calendar",
      parameters: {
        type: "object",
        properties: {},
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "calendar_create_event",
      description: "Create a new event in Apple Calendar",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "The event title" },
          start_date: {
            type: "string",
            description: "Start date/time in ISO 8601 format",
          },
          end_date: {
            type: "string",
            description: "End date/time in ISO 8601 format",
          },
          calendar_name: {
            type: "string",
            description: "Calendar name (e.g. 'Work', 'Personal'). Uses default calendar if omitted.",
          },
          location: {
            type: "string",
            description: "Event location. Optional.",
          },
          notes: {
            type: "string",
            description: "Event notes/description. Optional.",
          },
          all_day: {
            type: "boolean",
            description: "If true, create an all-day event. Defaults to false.",
          },
        },
        required: ["title", "start_date", "end_date"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "calendar_get_events",
      description: "Get events from Apple Calendar within a date range",
      parameters: {
        type: "object",
        properties: {
          start_date: {
            type: "string",
            description: "Start of date range in ISO 8601 format",
          },
          end_date: {
            type: "string",
            description: "End of date range in ISO 8601 format",
          },
          calendar_name: {
            type: "string",
            description: "Filter by calendar name. Returns events from all calendars if omitted.",
          },
        },
        required: ["start_date", "end_date"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "calendar_update_event",
      description: "Update an existing event in Apple Calendar (searches by title within a date window)",
      parameters: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description: "Title of the event to find (fuzzy match)",
          },
          search_date: {
            type: "string",
            description: "Date near the event in ISO 8601 format (searches +/- 7 days)",
          },
          new_title: { type: "string", description: "New event title. Optional." },
          new_start_date: {
            type: "string",
            description: "New start date/time in ISO 8601 format. Optional.",
          },
          new_end_date: {
            type: "string",
            description: "New end date/time in ISO 8601 format. Optional.",
          },
          location: { type: "string", description: "New location. Optional." },
          notes: { type: "string", description: "New notes. Optional." },
        },
        required: ["title", "search_date"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "calendar_delete_event",
      description: "Delete an event from Apple Calendar (searches by title within a date window)",
      parameters: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description: "Title of the event to delete (fuzzy match)",
          },
          search_date: {
            type: "string",
            description: "Date near the event in ISO 8601 format (searches +/- 7 days)",
          },
        },
        required: ["title", "search_date"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "calendar_search_events",
      description: "Search for events by keyword in Apple Calendar",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Search keyword to match against event titles",
          },
          start_date: {
            type: "string",
            description: "Start of search range in ISO 8601 format. Defaults to today.",
          },
          end_date: {
            type: "string",
            description: "End of search range in ISO 8601 format. Defaults to 30 days from now.",
          },
        },
        required: ["query"],
      },
    },
  },
];

// Register calendar domain
registerDomain({
  name: "calendar",
  label: "Apple Calendar",
  description: "Create, read, update, delete, and search calendar events. List available calendars.",
  schemas: calendarToolSchemas,
});
