import { basename, dirname, relative } from "path";

export interface NoteChunk {
  noteId: string; // relative path from vault root
  title: string; // from frontmatter or filename
  folder: string; // parent directory relative to vault
  heading: string; // "## Introduction" or "" for preamble
  content: string; // text under this heading
  tags: string[]; // merged frontmatter + inline tags
}

export function parseFrontmatter(raw: string): { frontmatter: { title?: string; tags?: string[] }; body: string } {
  // Normalize CRLF to LF
  const normalized = raw.replace(/\r\n/g, "\n");

  if (!normalized.startsWith("---\n")) {
    return { frontmatter: {}, body: normalized };
  }

  const endIdx = normalized.indexOf("\n---", 3);
  if (endIdx === -1) {
    return { frontmatter: {}, body: normalized };
  }

  const yamlBlock = normalized.slice(4, endIdx);
  const body = normalized.slice(endIdx + 4).trimStart();

  const frontmatter: { title?: string; tags?: string[] } = {};
  let collectingTags = false;

  for (const line of yamlBlock.split("\n")) {
    const trimmed = line.trim();

    if (trimmed.startsWith("title:")) {
      collectingTags = false;
      frontmatter.title = trimmed.slice(6).trim().replace(/^["']|["']$/g, "");
    } else if (trimmed.startsWith("tags:")) {
      const inline = trimmed.slice(5).trim();
      if (inline.startsWith("[")) {
        // tags: [foo, bar]
        frontmatter.tags = inline
          .replace(/^\[|\]$/g, "")
          .split(",")
          .map((t) => t.trim().replace(/^["']|["']$/g, ""))
          .filter(Boolean);
        collectingTags = false;
      } else if (inline) {
        // tags: foo (single tag on same line)
        frontmatter.tags = [inline];
        collectingTags = false;
      } else {
        // tags:\n  - foo\n  - bar
        frontmatter.tags = [];
        collectingTags = true;
      }
    } else if (collectingTags && trimmed.startsWith("- ")) {
      frontmatter.tags!.push(trimmed.slice(2).trim().replace(/^["']|["']$/g, ""));
    } else if (/^\w+:/.test(trimmed)) {
      // New top-level YAML key — stop collecting tags
      collectingTags = false;
    }
  }

  return { frontmatter, body };
}

export function extractInlineTags(content: string): string[] {
  const tags = new Set<string>();
  let inCodeBlock = false;

  for (const line of content.split("\n")) {
    if (line.trimStart().startsWith("```")) {
      inCodeBlock = !inCodeBlock;
      continue;
    }
    if (inCodeBlock) continue;

    // Skip markdown heading lines
    if (/^#{1,6}\s/.test(line)) continue;

    const matches = line.matchAll(/(^|\s)#([a-zA-Z0-9_/-]+)/g);
    for (const m of matches) {
      tags.add(m[2]!);
    }
  }

  return [...tags];
}

export function chunkNote(filePath: string, vaultPath: string, rawContent: string): NoteChunk[] {
  const noteId = relative(vaultPath, filePath);
  const folder = dirname(noteId) === "." ? "" : dirname(noteId);
  const filenameTitle = basename(filePath, ".md");

  const { frontmatter, body } = parseFrontmatter(rawContent);
  const title = frontmatter.title || filenameTitle;

  const frontmatterTags = frontmatter.tags ?? [];
  const inlineTags = extractInlineTags(body);
  const tags = [...new Set([...frontmatterTags, ...inlineTags])];

  // Split by headings (h1-h3), but skip headings inside code blocks
  const lines = body.split("\n");
  const chunks: NoteChunk[] = [];
  let currentHeading = "";
  let currentContent: string[] = [];
  let inCodeBlock = false;

  for (const line of lines) {
    if (line.trimStart().startsWith("```")) {
      inCodeBlock = !inCodeBlock;
      currentContent.push(line);
      continue;
    }

    if (!inCodeBlock && /^#{1,3}\s+.+/.test(line)) {
      // Found a heading — flush previous section
      const content = currentContent.join("\n").trim();
      if (content) {
        chunks.push({ noteId, title, folder, heading: currentHeading, content, tags });
      }
      currentHeading = line.trim();
      currentContent = [];
    } else {
      currentContent.push(line);
    }
  }

  // Flush remaining content
  const remaining = currentContent.join("\n").trim();
  if (remaining) {
    chunks.push({ noteId, title, folder, heading: currentHeading, content: remaining, tags });
  }

  return chunks;
}
