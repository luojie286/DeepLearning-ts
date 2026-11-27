/**
 * 零 Token 确定性分类器：对应原 Python 版 study_agent/kb/classifier.py。
 * 分类优先级：frontmatter → 目录/文件名 → 代码文件启发式 → 关键词频率。
 */
import path from "node:path";
import type { Domain, Priority } from "../models.ts";
import { DOMAINS } from "../models.ts";

const DOMAIN_ALIASES: Record<string, Domain> = {
  theory: "theory",
  os: "theory",
  network: "theory",
  db: "theory",
  bagu: "theory",
  syntax: "syntax",
  lang: "syntax",
  language: "syntax",
  new_tech: "new_tech",
  "new-tech": "new_tech",
  tech: "new_tech",
  framework: "new_tech",
  project: "project",
  projects: "project",
  algo: "algorithm",
  algorithm: "algorithm",
  algorithms: "algorithm",
  leetcode: "algorithm",
  english: "english",
  en: "english",
  vocab: "english",
};

const DOMAIN_KEYWORDS: Record<Domain, readonly string[]> = {
  theory: [
    "页表", "虚拟内存", "缺页", "tcp", "udp", "http", "索引", "mvcc", "事务",
    "死锁", "进程", "线程", "调度", "缓存一致性", "cap", "分布式", "协议",
  ],
  syntax: [
    "右值", "std::move", "std::forward", "万能引用", "指针", "引用折叠", "语法",
    "闭包", "装饰器", "gil", "所有权", "borrow", "lifetime", "泛型", "template",
    "未定义行为", "ub", "const",
  ],
  new_tech: [
    "llm", "rag", "kv cache", "prompt caching", "transformer", "vllm",
    "kubernetes", "k8s", "docker", "langgraph", "mcp", "agent", "embedding",
    "微调", "lora", "新技术",
  ],
  project: [
    "项目", "复盘", "架构", "选型", "qps", "p99", "压测", "线上", "瓶颈",
    "宕机", "降级", "容错", "raft", "rocksdb", "grpc", "为什么选",
  ],
  algorithm: [
    "单调栈", "动态规划", "dp", "不变量", "时间复杂度", "空间复杂度", "均摊",
    "二分", "bfs", "dfs", "拓扑排序", "滑动窗口", "前缀和", "哨兵", "leetcode",
    "复杂度",
  ],
  english: [
    "vocabulary", "terminology", "latency", "throughput", "idempotent",
    "eviction", "expiration", "mitigate", "英语", "术语", "论文", "句型",
    "vs.", "word",
  ],
};

const CODE_EXTENSIONS = new Set([
  ".py", ".cpp", ".cc", ".h", ".hpp", ".go", ".rs", ".java", ".ts", ".js",
]);

export type FrontmatterValue = string | string[];
export type Frontmatter = Record<string, FrontmatterValue>;

export interface FrontmatterParseResult {
  meta: Frontmatter;
  body: string;
  hasFrontmatter: boolean;
}

/** 不依赖第三方库的轻量 YAML frontmatter 解析。 */
export function parseFrontmatter(text: string): FrontmatterParseResult {
  const empty: FrontmatterParseResult = { meta: {}, body: text, hasFrontmatter: false };
  if (!text.startsWith("---")) {
    return empty;
  }

  const lines = text.split("\n");
  if (lines.length < 3 || lines[0]!.trim() !== "---") {
    return empty;
  }

  let endIdx: number | null = null;
  for (let idx = 1; idx < Math.min(lines.length, 40); idx++) {
    if (lines[idx]!.trim() === "---") {
      endIdx = idx;
      break;
    }
  }
  if (endIdx === null) {
    return empty;
  }

  const meta: Frontmatter = {};
  for (const line of lines.slice(1, endIdx)) {
    const stripped = line.trim();
    if (!stripped || stripped.startsWith("#") || !stripped.includes(":")) {
      continue;
    }
    const colonIdx = stripped.indexOf(":");
    const key = stripped.slice(0, colonIdx).trim().toLowerCase();
    const val = stripped.slice(colonIdx + 1).trim();
    if (val.startsWith("[") && val.endsWith("]")) {
      const items = val
        .slice(1, -1)
        .split(",")
        .map((item) => item.trim().replace(/^['"]+|['"]+$/g, ""))
        .filter((item) => item.trim() !== "");
      meta[key] = items;
    } else {
      meta[key] = val.replace(/^['"]+|['"]+$/g, "");
    }
  }

  const body = lines.slice(endIdx + 1).join("\n").replace(/^\n+/, "");
  return { meta, body, hasFrontmatter: true };
}

/** 零 Token 确定性域分类：frontmatter -> 目录/文件名 -> 代码扩展名 -> 关键词频率。 */
export function classifyDomain(relPath: string, text: string, meta: Frontmatter): Domain {
  // 1. 显式 frontmatter
  const rawDomain = String(meta.domain ?? "").trim().toLowerCase();
  if (rawDomain in DOMAIN_ALIASES) {
    return DOMAIN_ALIASES[rawDomain]!;
  }

  // 2. 目录/文件名提示
  const parts = relPath.split("/").map((p) => p.toLowerCase());
  for (const part of parts.slice(0, -1)) {
    if (part in DOMAIN_ALIASES) {
      return DOMAIN_ALIASES[part]!;
    }
  }

  // 3. 代码文件扩展名启发式
  const ext = path.extname(relPath).toLowerCase();
  if (CODE_EXTENSIONS.has(ext)) {
    const lowerText = text.toLowerCase();
    if (["leetcode", "dp[", "stack", "bfs", "dfs", "O(n)"].some((k) => lowerText.includes(k))) {
      return "algorithm";
    }
    return "syntax";
  }

  // 4. 关键词频率打分
  const lowerText = text.toLowerCase();
  const scores = new Map<Domain, number>(DOMAINS.map((d) => [d, 0]));
  for (const domain of DOMAINS) {
    for (const kw of DOMAIN_KEYWORDS[domain]) {
      if (lowerText.includes(kw)) {
        scores.set(domain, (scores.get(domain) ?? 0) + 1);
      }
    }
  }

  // 与 Python max(scores, key=...) 一致：取迭代顺序中的第一个最大值
  let bestDomain: Domain = "theory";
  let bestScore = -1;
  for (const domain of DOMAINS) {
    const s = scores.get(domain) ?? 0;
    if (s > bestScore) {
      bestScore = s;
      bestDomain = domain;
    }
  }
  return bestScore > 0 ? bestDomain : "theory";
}

export function parsePriority(meta: Frontmatter): Priority {
  const raw = String(meta.priority ?? "normal").trim().toLowerCase();
  if (raw === "high") {
    return "high";
  }
  if (raw === "low") {
    return "low";
  }
  return "normal";
}

export function extractTags(meta: Frontmatter, domain: Domain, text: string): string[] {
  const tags: string[] = [];
  const rawTags = meta.tags;
  if (Array.isArray(rawTags)) {
    for (const t of rawTags) {
      const cleaned = String(t).trim().toLowerCase();
      if (cleaned) {
        tags.push(cleaned);
      }
    }
  } else if (typeof rawTags === "string" && rawTags) {
    for (const t of rawTags.split(/[,\s]+/)) {
      const cleaned = t.trim().toLowerCase();
      if (cleaned) {
        tags.push(cleaned);
      }
    }
  }

  if (!tags.includes(domain)) {
    tags.push(domain);
  }

  // 标签稀疏时，提取至多 3 个内联 hashtag（如 #raft）
  if (tags.length < 3) {
    const matches = text.match(/(?<!\w)#([A-Za-z][A-Za-z0-9_-]{1,20})/g) ?? [];
    for (const m of matches) {
      const t = m.slice(1).toLowerCase();
      if (!tags.includes(t)) {
        tags.push(t);
      }
      if (tags.length >= 5) {
        break;
      }
    }
  }

  return tags;
}
