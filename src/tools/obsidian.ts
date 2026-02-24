import { join, dirname, basename, relative } from "path";
import { existsSync, mkdirSync, unlinkSync, renameSync, readFileSync } from "fs";
import { search, indexNote, deleteNoteIndex, getVaultName } from "../rag/index";

// --- Vault Discovery ---

export function resolveVaultPath(): string | null {
  // 1. Explicit env var
  const envPath = process.env.OBSIDIAN_VAULT_PATH;
  if (envPath && envPath.trim()) {
    if (existsSync(envPath)) return envPath;
    console.warn(`[Obsidian] OBSIDIAN_VAULT_PATH set but path doesn't exist: ${envPath}`);
    return null;
  }

  // 2. Auto-detect from Obsidian config
  try {
    const configPath = join(
      process.env.HOME || "",
      "Library/Application Support/obsidian/obsidian.json",
    );
    const config = JSON.parse(readFileSync(configPath, "utf-8"));
    const vaults = config.vaults as Record<string, { path: string; open?: boolean }>;

    // Prefer open vault
    for (const [, vault] of Object.entries(vaults)) {
      if (vault.open && existsSync(vault.path)) {
        return vault.path;
      }
    }

    // Fall back to first existing vault
    for (const [, vault] of Object.entries(vaults)) {
      if (existsSync(vault.path)) {
        return vault.path;
      }
    }
  } catch {
    // Config not found or not parseable
  }

  return null;
}

// --- Fuzzy Match ---

async function listAllNotes(vaultPath: string): Promise<string[]> {
  const entries = await Array.fromAsync(
    new Bun.Glob("**/*.md").scan({ cwd: vaultPath, dot: false }),
  );
  return entries.filter(
    (e) => !e.startsWith(".obsidian/") && !e.startsWith(".trash/"),
  );
}

export async function fuzzyMatchNote(
  query: string,
  vaultPath: string,
): Promise<{ match: string; noteId: string }> {
  const notes = await listAllNotes(vaultPath);
  const queryLower = query.toLowerCase().replace(/\.md$/, "");

  const matches = notes.filter((n) => {
    const name = basename(n, ".md").toLowerCase();
    return name.includes(queryLower);
  });

  if (matches.length === 0) {
    throw new Error(`No note found matching "${query}"`);
  }
  if (matches.length > 1) {
    // Prefer exact match
    const exact = matches.find(
      (n) => basename(n, ".md").toLowerCase() === queryLower,
    );
    if (exact) {
      return { match: join(vaultPath, exact), noteId: exact };
    }
    const names = matches.slice(0, 5).map((n) => basename(n, ".md"));
    throw new Error(
      `Multiple notes match "${query}": ${names.join(", ")}${matches.length > 5 ? "..." : ""}`,
    );
  }

  return { match: join(vaultPath, matches[0]!), noteId: matches[0]! };
}

// --- Wiki-link Updater ---

/**
 * Update wiki-links when a note is moved between folders.
 * Handles: [[OldFolder/Name]] → [[NewFolder/Name]], [[Name]] stays unchanged (Obsidian resolves by basename).
 */
export async function updateWikiLinksForMove(
  noteName: string,
  oldFolder: string,
  newFolder: string,
  vaultPath: string,
): Promise<number> {
  // Only update folder-prefixed links: [[oldFolder/noteName]] → [[newFolder/noteName]]
  const oldPath = oldFolder ? `${oldFolder}/${noteName}` : noteName;
  const newPath = newFolder ? `${newFolder}/${noteName}` : noteName;

  if (oldPath === newPath) return 0;

  const notes = await listAllNotes(vaultPath);

  // Match [[oldFolder/Name]] and [[oldFolder/Name|display]]
  const pattern = new RegExp(
    `\\[\\[${escapeRegex(oldPath)}(\\|[^\\]]*)?\\]\\]`,
    "g",
  );

  let updated = 0;

  for (const noteRel of notes) {
    const fullPath = join(vaultPath, noteRel);
    let content: string;
    try {
      content = await Bun.file(fullPath).text();
    } catch {
      continue;
    }

    const newContent = content.replace(pattern, (_match, display) => {
      const disp = display || "";
      return `[[${newPath}${disp}]]`;
    });

    if (newContent !== content) {
      await Bun.write(fullPath, newContent);
      updated++;
    }
  }

  return updated;
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function sanitizeFilename(name: string): string {
  return name.replace(/[/\\:*?"<>|]/g, "-");
}

// --- Tool Functions ---

export async function notesSearch(args: { query: string }): Promise<unknown> {
  const results = await search(args.query, 3);
  if (results.length === 0) {
    return { status: "no_results", message: "No notes found matching your query." };
  }
  return {
    status: "found",
    results: results.map((r) => ({
      title: r.title,
      folder: r.folder || "(root)",
      heading: r.heading || "(preamble)",
      snippet: r.snippet,
      tags: r.tags,
      obsidianUri: r.obsidianUri,
    })),
  };
}

export async function notesRead(args: { title: string }): Promise<unknown> {
  const vp = process.env.OBSIDIAN_VAULT_PATH!;
  const { match, noteId } = await fuzzyMatchNote(args.title, vp);

  const content = await Bun.file(match).text();
  const truncated = content.length > 2000;

  return {
    status: "read",
    title: basename(noteId, ".md"),
    noteId,
    content: truncated ? content.slice(0, 2000) + "\n\n... (truncated)" : content,
  };
}

export async function notesCreate(args: {
  title: string;
  content?: string;
  folder?: string;
  tags?: string[];
}): Promise<unknown> {
  const vp = process.env.OBSIDIAN_VAULT_PATH!;
  const safeName = sanitizeFilename(args.title);
  const folder = args.folder || "";
  const dir = folder ? join(vp, folder) : vp;

  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }

  const filePath = join(dir, `${safeName}.md`);

  if (existsSync(filePath)) {
    return { status: "error", message: `Note "${args.title}" already exists.` };
  }

  let fileContent = "";
  if (args.tags && args.tags.length > 0) {
    fileContent += `---\ntags: [${args.tags.join(", ")}]\n---\n\n`;
  }
  fileContent += args.content || "";

  await Bun.write(filePath, fileContent);
  await indexNote(filePath);

  return { status: "created", title: args.title };
}

export async function notesAppend(args: {
  title: string;
  content: string;
}): Promise<unknown> {
  const vp = process.env.OBSIDIAN_VAULT_PATH!;
  const { match, noteId } = await fuzzyMatchNote(args.title, vp);

  const existing = await Bun.file(match).text();
  const updated = existing.trimEnd() + "\n\n" + args.content;

  await Bun.write(match, updated);
  await indexNote(match);

  return { status: "appended", title: basename(noteId, ".md") };
}

export async function notesDelete(args: { title: string }): Promise<unknown> {
  const vp = process.env.OBSIDIAN_VAULT_PATH!;
  const { match, noteId } = await fuzzyMatchNote(args.title, vp);

  unlinkSync(match);
  deleteNoteIndex(noteId);

  return { status: "deleted", title: basename(noteId, ".md") };
}

export async function notesMove(args: {
  title: string;
  to_folder: string;
}): Promise<unknown> {
  const vp = process.env.OBSIDIAN_VAULT_PATH!;
  const { match, noteId } = await fuzzyMatchNote(args.title, vp);
  const fileName = basename(match);
  const noteName = basename(match, ".md");
  const oldFolder = dirname(noteId) === "." ? "" : dirname(noteId);
  const targetDir = join(vp, args.to_folder);

  if (!existsSync(targetDir)) {
    mkdirSync(targetDir, { recursive: true });
  }

  const targetPath = join(targetDir, fileName);

  // Update folder-prefixed wiki-links before moving
  const linksUpdated = await updateWikiLinksForMove(noteName, oldFolder, args.to_folder, vp);

  // Delete old index, move file, re-index
  deleteNoteIndex(noteId);
  renameSync(match, targetPath);
  await indexNote(targetPath);

  return {
    status: "moved",
    title: noteName,
    from: oldFolder || "(root)",
    to: args.to_folder,
    linksUpdated,
  };
}

export async function notesGetFolders(): Promise<unknown> {
  const vp = process.env.OBSIDIAN_VAULT_PATH!;
  const notes = await listAllNotes(vp);
  const folders = new Set<string>();

  for (const note of notes) {
    const dir = dirname(note);
    if (dir !== ".") {
      folders.add(dir);
    }
  }

  return {
    status: "listed",
    folders: ["(root)", ...Array.from(folders).sort()],
  };
}

export async function notesOpen(args: { title: string }): Promise<unknown> {
  const vp = process.env.OBSIDIAN_VAULT_PATH!;
  const { noteId } = await fuzzyMatchNote(args.title, vp);
  const vName = getVaultName();
  const encodedVault = encodeURIComponent(vName);
  const encodedFile = encodeURIComponent(noteId.replace(/\.md$/, ""));
  const uri = `obsidian://open?vault=${encodedVault}&file=${encodedFile}`;

  Bun.spawn(["open", uri]);

  return { status: "opened", title: basename(noteId, ".md") };
}
