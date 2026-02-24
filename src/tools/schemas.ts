import type { ChatCompletionTool } from "openai/resources/chat/completions";
import { registerDomain, getDomainSummaries } from "./domains";
import type { DomainName } from "./domains";

export const reminderToolSchemas: ChatCompletionTool[] = [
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
  {
    type: "function",
    function: {
      name: "reminders_create_list",
      description: "Create a new reminder list in Apple Reminders",
      parameters: {
        type: "object",
        properties: {
          name: {
            type: "string",
            description: "Name for the new list",
          },
        },
        required: ["name"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "reminders_delete",
      description:
        "Delete a reminder by title (fuzzy match, incomplete reminders only)",
      parameters: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description: "Title of the reminder to delete (fuzzy match)",
          },
        },
        required: ["title"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "reminders_move",
      description: "Move a reminder to a different list",
      parameters: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description:
              "Title of the reminder to move (fuzzy match)",
          },
          to_list: {
            type: "string",
            description: "Name of the target list to move the reminder to",
          },
        },
        required: ["title", "to_list"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "reminders_delete_list",
      description:
        "Delete a reminder list. WARNING: all reminders in the list will be permanently deleted.",
      parameters: {
        type: "object",
        properties: {
          name: {
            type: "string",
            description: "Name of the list to delete",
          },
        },
        required: ["name"],
      },
    },
  },
];

// Register reminders domain
registerDomain({
  name: "reminders",
  label: "Apple Reminders",
  description: "Create, read, update, delete, and move reminders. Manage reminder lists.",
  schemas: reminderToolSchemas,
});

// Backward compat: toolSchemas is the same as reminderToolSchemas
export const toolSchemas = reminderToolSchemas;

export function buildMetaToolSchema(): ChatCompletionTool[] {
  const summaries = getDomainSummaries();
  const domainNames = summaries.map((s) => s.name);

  return [
    {
      type: "function",
      function: {
        name: "delegate_task",
        description:
          "Delegate a task to the execution agent. Provide the target domain and a clear, specific instruction with all resolved values (exact ISO 8601 dates, names, titles).",
        parameters: {
          type: "object",
          properties: {
            domain: {
              type: "string",
              enum: domainNames,
              description: "The domain to route this task to.",
            },
            instruction: {
              type: "string",
              description:
                "A precise instruction. Include concrete values: exact ISO dates (not 'tomorrow'), exact titles, exact names.",
            },
          },
          required: ["domain", "instruction"],
        },
      },
    },
  ];
}

