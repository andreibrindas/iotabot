import { unlinkSync } from "fs";
import { basename, resolve } from "path";
import { fuzzyMatchNote } from "./obsidian";
import { deleteNoteIndex } from "../rag/index";

interface ResolveResult {
  confirmMessage: string;
  resolvedMeta: Record<string, unknown>;
}

interface ConfirmableConfig {
  resolve(args: Record<string, unknown>): Promise<ResolveResult>;
  execute(resolvedMeta: Record<string, unknown>): Promise<unknown>;
}

const registry = new Map<string, ConfirmableConfig>();

registry.set("notes_delete", {
  async resolve(args) {
    const vp = process.env.OBSIDIAN_VAULT_PATH!;
    const { match, noteId } = await fuzzyMatchNote(args.title as string, vp);
    const title = basename(noteId, ".md");

    return {
      confirmMessage: `Delete note "${title}"?`,
      resolvedMeta: { title, noteId, fullPath: match },
    };
  },

  async execute(resolvedMeta) {
    const { fullPath, noteId, title } = resolvedMeta as {
      fullPath: string;
      noteId: string;
      title: string;
    };

    // Defense-in-depth: verify path is inside the vault
    const vp = resolve(process.env.OBSIDIAN_VAULT_PATH!);
    if (!resolve(fullPath).startsWith(vp + "/")) {
      throw new Error("Path escapes vault boundary");
    }

    unlinkSync(fullPath);
    deleteNoteIndex(noteId);

    return { status: "deleted", title };
  },
});

export function isConfirmable(toolName: string): boolean {
  return registry.has(toolName);
}

export function getConfirmableConfig(toolName: string): ConfirmableConfig | undefined {
  return registry.get(toolName);
}
