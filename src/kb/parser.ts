/**
 * 笔记解析与切片：对应原 Python 版 study_agent/kb/parser.py。
 * 支持 .md/.txt/.ipynb 与常见代码文件，按 H2/H3 切片并保留面包屑与代码块。
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
  classifyDomain,
  extractTags,
  parseFrontmatter,
  parsePriority,
  type Frontmatter,
} from "./classifier.ts";
import { normalizeNewlines, splitLines } from "../context/tokenizer.ts";
import type { ParsedDocument, ParsedSection } from "../models.ts";

export const SUPPORTED_EXTENSIONS = new Set([
  ".md", ".txt", ".ipynb",
  ".py", ".cpp", ".cc", ".h", ".hpp", ".go", ".rs", ".java", ".ts", ".js",
]);

const HEADING_RE = /^(#{1,3})\s+(.+?)\s*$/;
const CODE_BLOCK_RE = /```[\w+-]*\n(.*?)```/gs;
const SKIP_SECTION_HEADINGS = new Set([
  "修订记录", "更新日志", "修改记录", "变更记录", "changelog", "revision history",
]);

export function sha256Text(text: string): string {
  return crypto.createHash("sha256").update(text, "utf-8").digest("hex");
}

function extractIpynbMarkdown(rawJson: string): string {
  const data = JSON.parse(rawJson) as { cells?: Array<Record<string, unknown>> };
  const cells = data.cells ?? [];
  const parts: string[] = [];
  for (const cell of cells) {
    const ctype = cell.cell_type;
    const source = Array.isArray(cell.source) ? (cell.source as string[]).join("") : "";
    if (!source.trim()) {
      continue;
    }
    if (ctype === "markdown") {
      parts.push(source.trim());
    } else if (ctype === "code") {
      parts.push("```python\n" + source.trim() + "\n```");
    }
  }
  return parts.join("\n\n");
}

/** 按 H2/H3 切分 Markdown，保留标题面包屑与围栏代码块。 */
export function splitMarkdownSections(docTitle: string, body: string): ParsedSection[] {
  const lines = splitLines(body);
  const sections: ParsedSection[] = [];

  const state = {
    h1: docTitle,
    h2: "",
    currentHeading: docTitle,
    currentLines: [] as string[],
    inCodeFence: false,
  };

  const flush = (): void => {
    const raw = state.currentLines.join("\n").trim();
    if (!raw || raw.length < 25) {
      return;
    }
    if (
      SKIP_SECTION_HEADINGS.has(state.currentHeading.trim().toLowerCase()) ||
      SKIP_SECTION_HEADINGS.has(state.h2.trim().toLowerCase())
    ) {
      return;
    }
    const crumbs = [state.h1, state.h2, state.currentHeading].filter((c) => c !== "");
    // 去重相邻重复的面包屑部分
    const deduped: string[] = [];
    for (const c of crumbs) {
      if (deduped.length === 0 || deduped[deduped.length - 1] !== c) {
        deduped.push(c);
      }
    }
    const breadcrumb = deduped.join(" > ");
    const codeBlocks = [...raw.matchAll(CODE_BLOCK_RE)].map((m) => m[0]);
    sections.push({
      breadcrumb,
      heading: state.currentHeading,
      rawText: raw,
      contentHash: sha256Text(breadcrumb + "\n" + raw),
      codeBlocks,
    });
  };

  for (const line of lines) {
    const stripped = line.trim();
    if (stripped.startsWith("```")) {
      state.inCodeFence = !state.inCodeFence;
      state.currentLines.push(line);
      continue;
    }

    if (!state.inCodeFence) {
      const m = HEADING_RE.exec(line);
      if (m) {
        const level = m[1]!.length;
        const title = m[2]!.trim();
        if (level === 1) {
          flush();
          state.h1 = title;
          state.h2 = "";
          state.currentHeading = title;
          state.currentLines = [];
          continue;
        } else if (level === 2) {
          flush();
          state.h2 = title;
          state.currentHeading = title;
          state.currentLines = [];
          continue;
        } else if (level === 3) {
          flush();
          state.currentHeading = title;
          state.currentLines = [];
          continue;
        }
      }
    }

    state.currentLines.push(line);
  }

  flush();

  if (sections.length === 0 && body.trim()) {
    const raw = body.trim();
    sections.push({
      breadcrumb: docTitle,
      heading: docTitle,
      rawText: raw,
      contentHash: sha256Text(docTitle + "\n" + raw),
      codeBlocks: [...raw.matchAll(CODE_BLOCK_RE)].map((m) => m[0]),
    });
  }

  return sections;
}

export function parseFile(filePath: string, notesRoot: string): ParsedDocument {
  const relPath = path.relative(notesRoot, filePath).split(path.sep).join("/");
  const rawContent = normalizeNewlines(fs.readFileSync(filePath, "utf-8"));
  const ext = path.extname(filePath).toLowerCase();

  let meta: Frontmatter = {};
  let body: string;
  let hasFm = false;

  if (ext === ".ipynb") {
    body = extractIpynbMarkdown(rawContent);
  } else if (ext === ".md" || ext === ".txt") {
    const parsed = parseFrontmatter(rawContent);
    meta = parsed.meta;
    body = parsed.body;
    hasFm = parsed.hasFrontmatter;
  } else {
    const lang = ext.slice(1);
    body = "```" + lang + "\n" + rawContent.trim() + "\n```";
  }

  let title = String(meta.title ?? "").trim();
  if (!title) {
    // 尝试第一个 H1 标题
    for (const line of splitLines(body)) {
      if (line.startsWith("# ")) {
        title = line.slice(2).trim();
        break;
      }
    }
    if (!title) {
      title = path.basename(filePath, ext).replace(/-/g, " ").replace(/_/g, " ");
    }
  }

  const ignored = ["true", "1", "yes"].includes(String(meta.ignore ?? "").trim().toLowerCase());
  const domain = classifyDomain(relPath, body, meta);
  const priority = parsePriority(meta);
  const tags = extractTags(meta, domain, body);
  const sections = ignored ? [] : splitMarkdownSections(title, body);

  return {
    path: relPath,
    title,
    domain,
    tags,
    priority,
    contentHash: sha256Text(rawContent),
    charCount: rawContent.length,
    hasFrontmatter: hasFm,
    sections,
    ignored,
  };
}

function comparePathSegments(a: string, b: string): number {
  const pa = a.split("/");
  const pb = b.split("/");
  const n = Math.min(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    if (pa[i]! < pb[i]!) return -1;
    if (pa[i]! > pb[i]!) return 1;
  }
  return pa.length - pb.length;
}

/** 发现 notes 目录下所有支持的笔记文件（跳过隐藏路径，稳定排序）。 */
export function discoverNoteFiles(notesRoot: string): string[] {
  if (!fs.existsSync(notesRoot)) {
    return [];
  }
  const relFiles: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((x, y) =>
      x.name < y.name ? -1 : x.name > y.name ? 1 : 0,
    )) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(notesRoot, full).split(path.sep).join("/");
      if (rel.split("/").some((part) => part.startsWith("."))) {
        continue;
      }
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && SUPPORTED_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        relFiles.push(rel);
      }
    }
  };
  walk(notesRoot);
  relFiles.sort(comparePathSegments);
  return relFiles.map((rel) => path.join(notesRoot, rel.split("/").join(path.sep)));
}
