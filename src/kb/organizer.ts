/**
 * 知识库健康体检与整理建议：对应原 Python 版 study_agent/kb/organizer.py。
 * 非破坏性检查目录放置、frontmatter、切片粒度与重复标题。
 */
import { DOMAINS } from "../models.ts";
import { discoverNoteFiles, parseFile } from "./parser.ts";

const STANDARD_DIRS = new Set<string>([...DOMAINS, "projects", "algorithms"]);

export interface AuditIssue {
  severity: "info" | "warn";
  path: string;
  message: string;
  suggestion: string;
}

export interface AuditReport {
  totalFiles: number;
  totalSections: number;
  domainDistribution: Record<string, number>;
  issues: AuditIssue[];
}

export function auditKnowledgeBase(notesDir: string): AuditReport {
  const report: AuditReport = {
    totalFiles: 0,
    totalSections: 0,
    domainDistribution: {},
    issues: [],
  };
  const files = discoverNoteFiles(notesDir);
  report.totalFiles = files.length;

  const seenHeadings = new Map<string, string>();

  for (const fpath of files) {
    const doc = parseFile(fpath, notesDir);
    if (doc.ignored) {
      continue;
    }
    report.totalSections += doc.sections.length;
    report.domainDistribution[doc.domain] = (report.domainDistribution[doc.domain] ?? 0) + 1;

    // 1. 检查目录放置
    const parts = doc.path.split("/");
    if (parts.length === 1 || !STANDARD_DIRS.has(parts[0]!.toLowerCase())) {
      const targetDir =
        doc.domain === "project"
          ? "projects"
          : doc.domain === "algorithm"
            ? "algorithms"
            : doc.domain;
      report.issues.push({
        severity: "info",
        path: doc.path,
        message: `位于非标准目录（自动推断域: ${doc.domain}）`,
        suggestion: `建议移动到 notes/${targetDir}/ 或添加 frontmatter domain 字段`,
      });
    }

    // 2. Markdown 缺少 frontmatter
    const ext = fpath.slice(fpath.lastIndexOf(".")).toLowerCase();
    if (ext === ".md" && !doc.hasFrontmatter) {
      report.issues.push({
        severity: "info",
        path: doc.path,
        message: "缺少 YAML Frontmatter 元数据",
        suggestion: "可在顶部添加 title / domain / tags / priority 以提高分类与调度精度",
      });
    }

    // 3. 缺少二级标题切分的超大单体文件
    if (doc.charCount > 3000 && doc.sections.length <= 1) {
      report.issues.push({
        severity: "warn",
        path: doc.path,
        message: `单文件较大 (${doc.charCount} 字符) 且缺少 ## 二级标题切分`,
        suggestion: "建议按核心子主题拆分为多个 ## 小节，以便生成更精准的低 Token 知识卡片",
      });
    }

    // 4. 过短的占位文件
    if (doc.charCount < 80) {
      report.issues.push({
        severity: "warn",
        path: doc.path,
        message: `内容过短 (${doc.charCount} 字符)，信息密度偏低`,
        suggestion: "建议补充核心机制、易错点或对比权衡，或合并到相邻笔记",
      });
    }

    // 5. 跨文件重复的小节标题
    for (const sec of doc.sections) {
      const normH = sec.heading.trim().toLowerCase();
      if (normH.length >= 4 && seenHeadings.has(normH) && seenHeadings.get(normH) !== doc.path) {
        report.issues.push({
          severity: "warn",
          path: doc.path,
          message: `小节标题 '${sec.heading}' 与 ${seenHeadings.get(normH)} 重复`,
          suggestion: "建议合并重复知识点，避免复习队列出现冗余题目",
        });
      } else {
        seenHeadings.set(normH, doc.path);
      }
    }
  }

  return report;
}
