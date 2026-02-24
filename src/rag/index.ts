import { Database } from "bun:sqlite";
import { pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers";
import { join, relative } from "path";

// macOS Apple SQLite has extension loading compiled out; use Homebrew's vanilla build
Database.setCustomSQLite("/opt/homebrew/opt/sqlite/lib/libsqlite3.dylib");
import { chunkNote, type NoteChunk } from "./chunker";
import { startWatcher, stopWatcher } from "./watcher";

// Module-level state
let db: Database | null = null;
let embedder: FeatureExtractionPipeline | null = null;
let vaultPath: string = "";
let vaultName: string = "";
let initialized = false;

export interface SearchResult {
  noteId: string;
  title: string;
  folder: string;
  heading: string;
  snippet: string;
  tags: string[];
  distance: number;
  obsidianUri: string;
}

function loadSqliteVec(database: Database): void {
  const path = join(
    import.meta.dir,
    "../../node_modules/sqlite-vec-darwin-arm64/vec0",
  );
  database.loadExtension(path);
}

function toBytes(f32: Float32Array): Uint8Array {
  return new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength);
}

export async function initRAG(vault: string): Promise<void> {
  if (initialized) return;

  vaultPath = vault;
  vaultName = vault.split("/").pop() || "vault";

  // Init DB inside vault's .obsidian directory
  const dbPath = join(vault, ".obsidian", "iotabot-index.db");
  db = new Database(dbPath);
  db.exec("PRAGMA journal_mode=WAL;");

  loadSqliteVec(db);

  // Create tables
  db.exec(`
    CREATE TABLE IF NOT EXISTS notes_chunks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      note_id TEXT NOT NULL,
      title TEXT NOT NULL,
      folder TEXT NOT NULL DEFAULT '',
      heading TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL,
      tags TEXT NOT NULL DEFAULT '[]'
    );
    CREATE INDEX IF NOT EXISTS idx_chunks_note_id ON notes_chunks(note_id);
  `);

  db.exec(`
    CREATE VIRTUAL TABLE IF NOT EXISTS vec_chunks USING vec0(
      chunk_id INTEGER PRIMARY KEY,
      embedding float[384] distance_metric=cosine
    );
  `);

  // Load embedder
  console.log("[RAG] Loading embedding model...");
  embedder = await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2");
  console.log("[RAG] Embedding model loaded.");

  initialized = true;

  // Fire background indexing (non-blocking)
  indexAllNotes().catch((err) =>
    console.error("[RAG] Background indexing failed:", err),
  );

  // Start file watcher
  startWatcher(vaultPath);
}

export async function embed(text: string): Promise<Float32Array> {
  if (!embedder) throw new Error("Embedder not initialized");
  const output = await embedder(text, { pooling: "mean", normalize: true });
  if (output.data instanceof Float32Array) return output.data;
  // Fallback: copy data into Float32Array
  const arr = new Float32Array(output.dims[output.dims.length - 1]!);
  for (let i = 0; i < arr.length; i++) arr[i] = Number(output.data[i]);
  return arr;
}

export async function indexAllNotes(): Promise<void> {
  if (!db) return;

  console.log("[RAG] Indexing all notes...");
  const start = performance.now();
  let count = 0;

  const entries = await Array.fromAsync(new Bun.Glob("**/*.md").scan({ cwd: vaultPath, dot: false }));
  for (const entry of entries) {
    // Skip .obsidian and .trash directories
    if (entry.startsWith(".obsidian/") || entry.startsWith(".trash/")) continue;
    const filePath = join(vaultPath, entry);
    await indexNote(filePath);
    count++;
  }

  console.log(`[RAG] Indexed ${count} notes in ${Math.round(performance.now() - start)}ms`);
}

export async function indexNote(filePath: string): Promise<void> {
  if (!db) return;

  const noteId = relative(vaultPath, filePath);

  // Delete existing chunks for this note
  deleteNoteIndex(noteId);

  // Read and chunk
  let rawContent: string;
  try {
    rawContent = await Bun.file(filePath).text();
  } catch {
    return; // file may have been deleted between scan and read
  }

  const chunks = chunkNote(filePath, vaultPath, rawContent);

  const insertChunk = db.prepare(
    "INSERT INTO notes_chunks (note_id, title, folder, heading, content, tags) VALUES (?, ?, ?, ?, ?, ?)",
  );
  const insertVec = db.prepare(
    "INSERT INTO vec_chunks (chunk_id, embedding) VALUES (?, ?)",
  );

  db.exec("BEGIN");
  try {
    for (const chunk of chunks) {
      // Embed using title + heading + content for richer context
      const embedText = [chunk.title, chunk.heading, chunk.content]
        .filter(Boolean)
        .join(" | ");
      const embedding = await embed(embedText);

      const result = insertChunk.run(
        chunk.noteId,
        chunk.title,
        chunk.folder,
        chunk.heading,
        chunk.content,
        JSON.stringify(chunk.tags),
      );
      const chunkId = Number(result.lastInsertRowid);
      insertVec.run(chunkId, toBytes(embedding));
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function deleteNoteIndex(noteId: string): void {
  if (!db) return;

  // Get chunk IDs first for vec table cleanup
  const rows = db.query("SELECT id FROM notes_chunks WHERE note_id = ?").all(noteId) as { id: number }[];
  if (rows.length > 0) {
    const ids = rows.map((r) => r.id);
    const placeholders = ids.map(() => "?").join(",");
    db.run(`DELETE FROM vec_chunks WHERE chunk_id IN (${placeholders})`, ids);
    db.run("DELETE FROM notes_chunks WHERE note_id = ?", [noteId]);
  }
}

export async function search(query: string, limit = 3): Promise<SearchResult[]> {
  if (!db || !initialized) return [];

  const queryEmbedding = await embed(query);

  const rows = db
    .query(
      `SELECT
        vc.chunk_id,
        vc.distance,
        nc.note_id,
        nc.title,
        nc.folder,
        nc.heading,
        nc.content,
        nc.tags
      FROM vec_chunks vc
      JOIN notes_chunks nc ON nc.id = vc.chunk_id
      WHERE embedding MATCH ? AND k = ?
      ORDER BY distance`,
    )
    .all(toBytes(queryEmbedding), limit) as Array<{
    chunk_id: number;
    distance: number;
    note_id: string;
    title: string;
    folder: string;
    heading: string;
    content: string;
    tags: string;
  }>;

  return rows.map((row) => {
    const encodedVault = encodeURIComponent(vaultName);
    const encodedFile = encodeURIComponent(row.note_id.replace(/\.md$/, ""));
    return {
      noteId: row.note_id,
      title: row.title,
      folder: row.folder,
      heading: row.heading,
      snippet: row.content.slice(0, 200),
      tags: JSON.parse(row.tags),
      distance: row.distance,
      obsidianUri: `obsidian://open?vault=${encodedVault}&file=${encodedFile}`,
    };
  });
}

export function isInitialized(): boolean {
  return initialized;
}

export function getVaultPath(): string {
  return vaultPath;
}

export function getVaultName(): string {
  return vaultName;
}
