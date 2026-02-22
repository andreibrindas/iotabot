import type { ChatCompletionTool } from "openai/resources/chat/completions";

export const toolSchemas: ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "reminders_create",
      description: "Create a new reminder in Apple Reminders",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "The reminder title" },
          list_name: {
            type: "string",
            description:
              "Reminders list name (e.g. 'Work', 'Personal'). Uses default list if omitted.",
          },
          due_date: {
            type: "string",
            description: "Due date in ISO 8601 format. Optional.",
          },
          notes: {
            type: "string",
            description: "Additional notes. Optional.",
          },
          priority: {
            type: "number",
            description: "1=high, 5=medium, 9=low, 0=none. Optional.",
          },
        },
        required: ["title"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "reminders_get",
      description:
        "Get reminders from Apple Reminders, optionally filtered by list and completion status",
      parameters: {
        type: "object",
        properties: {
          list_name: {
            type: "string",
            description: "Filter by list name. Returns all lists if omitted.",
          },
          completed: {
            type: "boolean",
            description:
              "If true, return completed. If false, return incomplete. Defaults to false.",
          },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "reminders_complete",
      description: "Mark a reminder as completed",
      parameters: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description: "Title of the reminder to complete (fuzzy match)",
          },
        },
        required: ["title"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "reminders_update",
      description: "Update an existing reminder's properties",
      parameters: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description:
              "Current title of the reminder to update (fuzzy match)",
          },
          new_title: { type: "string", description: "New title. Optional." },
          due_date: {
            type: "string",
            description: "New due date in ISO 8601. Optional.",
          },
          notes: { type: "string", description: "New notes. Optional." },
          priority: {
            type: "number",
            description: "New priority (1/5/9/0). Optional.",
          },
        },
        required: ["title"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "reminders_get_lists",
      description: "Get all available reminder lists",
      parameters: {
        type: "object",
        properties: {},
        required: [],
      },
    },
  },
];
