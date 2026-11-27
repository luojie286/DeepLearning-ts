/**
 * 渐进式上下文构建（Tier 0 索引 → Tier 1 蒸馏卡 → Tier 2 限额原文）：
 * 对应原 Python 版 study_agent/context/builder.py。
 */
import { estimateTokens, truncateToTokens } from "./tokenizer.ts";
import { getEvaluateStaticPrefix, getGenerateStaticPrefix } from "../engine/prompts.ts";
import type { ContextPacket, KnowledgeCard, ReviewMode } from "../models.ts";

/** 需要精确代码/指标细节的模式，在 L2+ 即升级到 Tier 2 */
const DETAIL_SENSITIVE_MODES: ReadonlySet<ReviewMode> = new Set(["project", "syntax", "algo"]);

/** 渐进披露：默认 Tier 1（蒸馏卡片），仅在需要时升级 Tier 2（原始切片）。 */
export function decideContextTier(
  mode: ReviewMode,
  level: number,
  forceTier?: number | null,
): number {
  if (forceTier === 1 || forceTier === 2) {
    return forceTier;
  }
  if (level >= 3) {
    return 2;
  }
  if (level === 2 && DETAIL_SENSITIVE_MODES.has(mode)) {
    return 2;
  }
  return 1;
}

function formatCardContext(
  card: KnowledgeCard,
  tier: number,
  weaknesses: string[],
  tier1Budget: number,
  tier2Budget: number,
): string {
  const parts: string[] = [];
  if (tier === 1) {
    const body = truncateToTokens(card.distilledText, tier1Budget);
    parts.push(`【卡片】\n${body}`);
  } else {
    // Tier 2: 紧凑蒸馏标题 + 限额原文切片（保留精确细节/代码）
    const rawSlice = truncateToTokens(card.rawText, tier2Budget);
    parts.push(`【主题】${card.breadcrumb} (${card.domain})\n【原文片段】\n${rawSlice}`);
  }

  if (weaknesses.length > 0) {
    const wText = weaknesses.slice(0, 2).map((w) => w.slice(0, 40)).join("; ");
    parts.push(`【历史盲区(优先针对)】${wText}`);
  }

  return parts.join("\n");
}

export interface ContextBuildArgs {
  tier1Budget?: number;
  tier2Budget?: number;
  forceTier?: number | null;
}

/** 为出题构建缓存对齐、预算受控的上下文包。 */
export function buildGenerateContext(
  card: KnowledgeCard,
  mode: ReviewMode,
  level: number,
  weaknesses: string[],
  baselineFullDocTokens: number,
  options: ContextBuildArgs = {},
): ContextPacket {
  const tier1Budget = options.tier1Budget ?? 180;
  const tier2Budget = options.tier2Budget ?? 380;
  const tier = decideContextTier(mode, level, options.forceTier ?? null);
  const staticPrefix = getGenerateStaticPrefix(mode);
  const cardCtx = formatCardContext(card, tier, weaknesses, tier1Budget, tier2Budget);
  const dynamicSuffix = `${cardCtx}\n【要求】请出1道 L${level} 难度题目。`;

  return {
    cardId: card.cardId,
    mode,
    level,
    tierUsed: tier,
    staticPrefix,
    dynamicSuffix,
    prefixTokens: estimateTokens(staticPrefix),
    suffixTokens: estimateTokens(dynamicSuffix),
    baselineFullDocTokens,
  };
}

/** 为判题构建无状态、紧凑的上下文包。 */
export function buildEvaluateContext(
  card: KnowledgeCard,
  mode: ReviewMode,
  level: number,
  question: string,
  userAnswer: string,
  baselineFullDocTokens: number,
  options: ContextBuildArgs = {},
): ContextPacket {
  const tier1Budget = options.tier1Budget ?? 180;
  const tier2Budget = options.tier2Budget ?? 380;
  const tier = decideContextTier(mode, level, options.forceTier ?? null);
  const staticPrefix = getEvaluateStaticPrefix(mode);
  const cardCtx = formatCardContext(card, tier, [], tier1Budget, tier2Budget);
  const boundedAnswer = truncateToTokens(userAnswer, 260);
  const dynamicSuffix =
    `${cardCtx}\n` +
    `【题目(L${level})】${question}\n` +
    `【用户回答】${boundedAnswer}`;

  return {
    cardId: card.cardId,
    mode,
    level,
    tierUsed: tier,
    staticPrefix,
    dynamicSuffix,
    prefixTokens: estimateTokens(staticPrefix),
    suffixTokens: estimateTokens(dynamicSuffix),
    baselineFullDocTokens,
  };
}
