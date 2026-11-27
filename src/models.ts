/**
 * 领域模型：对应原 Python 版 study_agent/models.py。
 * 使用字符串联合类型 + as const 常量表替代 Python Enum，
 * 以便 Node.js 直接以可擦除语法运行 .ts 源文件。
 */

export const DOMAINS = ["theory", "syntax", "new_tech", "project", "algorithm", "english"] as const;
export type Domain = (typeof DOMAINS)[number];

export const REVIEW_MODES = ["bagu", "project", "syntax", "algo", "open", "english"] as const;
export type ReviewMode = (typeof REVIEW_MODES)[number];

export function isDomain(value: string): value is Domain {
  return (DOMAINS as readonly string[]).includes(value);
}

export function isReviewMode(value: string): value is ReviewMode {
  return (REVIEW_MODES as readonly string[]).includes(value);
}

/** 各知识域的默认考核模式 */
export const DOMAIN_DEFAULT_MODE: Record<Domain, ReviewMode> = {
  theory: "bagu", // 八股深挖
  syntax: "syntax", // 语法细节
  new_tech: "open", // 开放思考与拓展
  project: "project", // 项目拷打
  algorithm: "algo", // 算法思维
  english: "english", // 计算机英语
};

export type Priority = "high" | "normal" | "low";

export const PRIORITY_WEIGHT: Record<Priority, number> = {
  high: 1.35,
  normal: 1.0,
  low: 0.75,
};

export interface ParsedSection {
  breadcrumb: string;
  heading: string;
  rawText: string;
  contentHash: string;
  codeBlocks: string[];
}

export interface ParsedDocument {
  path: string;
  title: string;
  domain: Domain;
  tags: string[];
  priority: Priority;
  contentHash: string;
  charCount: number;
  hasFrontmatter: boolean;
  sections: ParsedSection[];
  ignored: boolean;
}

export interface FSRSState {
  stability: number;
  difficulty: number;
  reps: number;
  lapses: number;
  lastReviewAt: Date | null;
  dueAt: Date | null;
}

export function defaultFSRSState(): FSRSState {
  return {
    stability: 0.0,
    difficulty: 5.0,
    reps: 0,
    lapses: 0,
    lastReviewAt: null,
    dueAt: null,
  };
}

export interface KnowledgeCard {
  cardId: string;
  docPath: string;
  breadcrumb: string;
  domain: Domain;
  tags: string[];
  priority: Priority;
  contentHash: string;
  distilledText: string;
  rawText: string;
  distilledTokens: number;
  rawTokens: number;
  level: number; // L1..L4
  fsrs: FSRSState;
  weaknessCount: number;
}

export interface ContextPacket {
  cardId: string;
  mode: ReviewMode;
  level: number;
  /** 1 = 蒸馏卡片；2 = 蒸馏 + 限额原文切片 */
  tierUsed: number;
  staticPrefix: string;
  dynamicSuffix: string;
  prefixTokens: number;
  suffixTokens: number;
  baselineFullDocTokens: number;
}

export function totalInputTokens(packet: ContextPacket): number {
  return packet.prefixTokens + packet.suffixTokens;
}

export interface ReviewQuestion {
  question: string;
  hint: string;
  focus: string;
  isExtension: boolean;
}

export interface ReviewEvaluation {
  /** 1=Again, 2=Hard, 3=Good, 4=Easy */
  rating: number;
  verdict: string;
  gap: string;
  followup: string;
}

export interface TokenUsageRecord {
  operation: "generate" | "evaluate";
  modelTier: "cheap" | "strong" | "offline";
  modelName: string;
  mode: string;
  level: number;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  baselineTokens: number;
  estimatedCostUsd: number;
}
