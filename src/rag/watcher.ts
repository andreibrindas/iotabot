import { watch, type FSWatcher } from "fs";
import { indexNote, deleteNoteIndex } from "./index";
import { join, relative } from "path";
import { existsSync } from "fs";

let watcher: FSWatcher | null = null;
const debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();

const DEBOUNCE_MS = 500;

export function startWatcher(vaultPath: string): void {
  if (watcher) return;

  console.log("[Watcher] Starting file watcher on vault...");

  watcher = watch(vaultPath, { recursive: true }, (_event, filename) => {
    if (!filename) return;

    // Skip non-markdown files
    if (!filename.endsWith(".md")) return;

    // Skip .obsidian and .trash directories
    if (filename.startsWith(".obsidian/") || filename.startsWith(".trash/")) return;

    // Debounce: editors trigger multiple events per save
    const existing = debounceTimers.get(filename);
    if (existing) clearTimeout(existing);

    debounceTimers.set(
      filename,
      setTimeout(() => {
        debounceTimers.delete(filename);
        const fullPath = join(vaultPath, filename);
        // Use relative() for consistent noteId computation with indexNote/chunker
        const noteId = relative(vaultPath, fullPath);

        if (existsSync(fullPath)) {
          console.log(`[Watcher] Re-indexing: ${noteId}`);
          indexNote(fullPath).catch((err) =>
            console.error(`[Watcher] Failed to index ${noteId}:`, err),
          );
        } else {
          console.log(`[Watcher] Deleted: ${noteId}`);
          deleteNoteIndex(noteId);
        }
      }, DEBOUNCE_MS),
    );
  });
}

export function stopWatcher(): void {
  if (watcher) {
    watcher.close();
    watcher = null;
  }
  for (const timer of debounceTimers.values()) {
    clearTimeout(timer);
  }
  debounceTimers.clear();
}
