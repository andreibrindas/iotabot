import type { ChatCompletionTool } from "openai/resources/chat/completions";
import { registerDomain } from "./domains";
import { resolveVaultPath } from "./obsidian";

export const notesToolSchemas: ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "notes_search",
      description:
        "Search notes semantically using natural language. Returns top 3 matching chunks with title, folder, heading, and snippet.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Natural language search query (semantic, not keyword-based)",
          },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "notes_read",
      description:
        "Read a specific note by title (fuzzy match). Returns content truncated at 2000 characters.",
      parameters: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description: "Title or partial title of the note to read (fuzzy match)",
          },
        },
        required: ["title"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "notes_create",
      description:
        "Create a new markdown note with optional frontmatter tags and folder placement.",
      parameters: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description: "Title for the new note (becomes filename)",
          },
          content: {
            type: "string",
            description: "Markdown content for the note. Optional.",
          },
          folder: {
            type: "string",
            description: "Folder path within vault (e.g. 'Projects/Work'). Created if needed. Optional.",
          },
          tags: {
            type: "array",
            items: { type: "string" },
            description: "Tags for frontmatter (e.g. ['project', 'work']). Optional.",
          },
        },
        required: ["title"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "notes_append",
      description:
        "Append content to an existing note. Does NOT replace existing content — adds to the end.",
      parameters: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description: "Title of the note to append to (fuzzy match)",
          },
          content: {
            type: "string",
            description: "Markdown content to append",
          },
        },
        required: ["title", "content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "notes_delete",
      description: "Delete a note by title (fuzzy match)",
      parameters: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description: "Title of the note to delete (fuzzy match)",
          },
        },
        required: ["title"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "notes_move",
      description:
        "Move a note to a different folder. Automatically updates all [[wiki-links]] across the vault.",
      parameters: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description: "Title of the note to move (fuzzy match)",
          },
          to_folder: {
            type: "string",
            description: "Target folder path (e.g. 'Archive', 'Projects/Done')",
          },
        },
        required: ["title", "to_folder"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "notes_get_folders",
      description: "List all folders in the Obsidian vault",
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
      name: "notes_open",
      description: "Open a note in the Obsidian app",
      parameters: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description: "Title of the note to open (fuzzy match)",
          },
        },
        required: ["title"],
      },
    },
  },
];

// Conditional registration: only if vault is found
const vaultPath = resolveVaultPath();
if (vaultPath) {
  process.env.OBSIDIAN_VAULT_PATH = vaultPath;
  registerDomain({
    name: "notes",
    label: "Notes (Obsidian)",
    description:
      "Search, read, create, append, delete, move, and open notes in an Obsidian vault. Semantic search via embeddings.",
    schemas: notesToolSchemas,
  });
  console.log(`[Obsidian] Registered notes domain for vault: ${vaultPath}`);
} else {
  console.log("[Obsidian] No vault found — notes domain not registered.");
}
