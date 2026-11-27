/**
 * 零 Token 本地知识卡片蒸馏器：对应原 Python 版 study_agent/kb/card_extractor.py。
 * 提取高信号要点、陷阱/权衡与紧凑代码片段，并严格控制在 maxTokens 内。
 */
import { estimateTokens, splitLines, truncateToTokens } from "../context/tokenizer.ts";
import type { Domain, ParsedSection } from "../models.ts";

const PITFALL_RE =
  /(陷阱|坑|注意|误区|代价|权衡|trade-?off|瓶颈|局限|痛点|vs\.?|ub|未定义|oom|脑裂)/i;
const CODE_FENCE_RE = /```[\w+-]*\n(.*?)```/gs;

export interface DistilledCard {
  distilled: string;
  distilledTokens: number;
  rawTokens: number;
}

export function distillSectionToCard(
  section: ParsedSection,
  domain: Domain,
  maxTokens = 180,
): DistilledCard {
  const rawTokens = estimateTokens(section.rawText);
  const textNoCode = section.rawText.replace(CODE_FENCE_RE, "");

  const keyPoints: string[] = [];
  const pitfalls: string[] = [];

  for (const line of splitLines(textNoCode)) {
    let cleaned = line.trim();
    if (!cleaned || cleaned.startsWith("#")) {
      continue;
    }
    // 去掉 Markdown 列表前缀
    cleaned = cleaned.replace(/^[-*+]\s+/, "");
    cleaned = cleaned.replace(/^\d+\.\s+/, "");
    if (cleaned.length < 6) {
      continue;
    }

    if (PITFALL_RE.test(cleaned)) {
      pitfalls.push(cleaned);
    } else {
      keyPoints.push(cleaned);
    }
  }

  const parts: string[] = [`[${domain}] ${section.breadcrumb}`];

  if (keyPoints.length > 0) {
    parts.push("要点:");
    for (const kp of keyPoints.slice(0, 4)) {
      parts.push(`- ${kp}`);
    }
  }

  if (pitfalls.length > 0) {
    parts.push("陷阱/权衡:");
    for (const pf of pitfalls.slice(0, 2)) {
      parts.push(`- ${pf}`);
    }
  }

  if (section.codeBlocks.length > 0) {
    // 仅保留第一个代码块，最多 8 行 + 收尾
    const firstBlock = section.codeBlocks[0]!.trim().split("\n");
    let compactCode: string;
    if (firstBlock.length > 10) {
      compactCode = firstBlock.slice(0, 8).join("\n") + "\n// ...\n" + firstBlock[firstBlock.length - 1];
    } else {
      compactCode = firstBlock.join("\n");
    }
    parts.push("代码:\n" + compactCode);
  }

  const distilledFull = parts.join("\n");
  const distilled = truncateToTokens(distilledFull, maxTokens);
  const distilledTokens = estimateTokens(distilled);
  return { distilled, distilledTokens, rawTokens };
}
