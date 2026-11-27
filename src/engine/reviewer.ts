/**
 * 复习引擎：对应原 Python 版 study_agent/engine/reviewer.py。
 * 出题 -> 用户作答 -> 评分/盲区提取 -> FSRS 状态更新 -> L1-L4 升降级，全链路 Token 记账。
 */
import type { AppConfig } from "../config.ts";
import {
  buildEvaluateContext,
  buildGenerateContext,
  type ContextBuildArgs,
} from "../context/builder.ts";
import {
  OfflineMockProvider,
  OpenAICompatibleProvider,
  type LLMProvider,
  type LLMResult,
} from "./llm.ts";
import type { StudyStore } from "../kb/store.ts";
import {
  DOMAIN_DEFAULT_MODE,
  type ContextPacket,
  type KnowledgeCard,
  type ReviewEvaluation,
  type ReviewMode,
  type ReviewQuestion,
} from "../models.ts";
import { FSRSScheduler, nextDifficultyLevel } from "../scheduler/fsrs.ts";
import { pyRound } from "../util.ts";

const JSON_BLOCK_RE = /\{.*\}/s;

function parseJsonStrict(raw: string): Record<string, unknown> {
  const text = raw.trim();
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    const m = JSON_BLOCK_RE.exec(text);
    if (m) {
      return JSON.parse(m[0]) as Record<string, unknown>;
    }
    throw new Error(`LLM did not return valid JSON: ${text.slice(0, 160)}`);
  }
}

export interface GeneratedTurn {
  card: KnowledgeCard;
  mode: ReviewMode;
  level: number;
  packet: ContextPacket;
  question: ReviewQuestion;
  llmResult: LLMResult;
}

export interface EvaluatedTurn {
  evaluation: ReviewEvaluation;
  newLevel: number;
  nextDueDays: number;
  packet: ContextPacket;
  llmResult: LLMResult;
}

export interface GenerateOptions {
  mode?: ReviewMode | null;
  overrideLevel?: number | null;
  forceTier?: number | null;
}

export class ReviewEngine {
  private readonly store: StudyStore;
  private readonly config: AppConfig;
  private readonly scheduler: FSRSScheduler;
  readonly provider: LLMProvider;

  constructor(
    store: StudyStore,
    config: AppConfig,
    provider?: LLMProvider | null,
    offline = false,
  ) {
    this.store = store;
    this.config = config;
    this.scheduler = new FSRSScheduler(undefined, config.desiredRetention);
    if (provider) {
      this.provider = provider;
    } else if (offline || !config.llmApiKey) {
      this.provider = new OfflineMockProvider();
    } else {
      this.provider = new OpenAICompatibleProvider(config);
    }
  }

  private logTokens(
    operation: "generate" | "evaluate",
    packet: ContextPacket,
    res: LLMResult,
  ): void {
    this.store.recordTokenUsage({
      operation,
      modelTier: res.modelTier as "cheap" | "strong" | "offline",
      modelName: res.modelName,
      mode: packet.mode,
      level: packet.level,
      inputTokens: res.inputTokens,
      cachedTokens: res.cachedTokens,
      outputTokens: res.outputTokens,
      baselineTokens: packet.baselineFullDocTokens,
      estimatedCostUsd: res.estimatedCostUsd,
    });
  }

  async generateQuestion(card: KnowledgeCard, options: GenerateOptions = {}): Promise<GeneratedTurn> {
    const chosenMode = options.mode ?? DOMAIN_DEFAULT_MODE[card.domain];
    const level = Math.max(1, Math.min(4, options.overrideLevel || card.level));
    const weaknesses = this.store.getUnresolvedWeaknesses(card.cardId, 2);
    const baselineTokens = this.store.getDocTotalTokens(card.docPath);

    const buildArgs: ContextBuildArgs = {
      tier1Budget: this.config.tier1MaxTokens,
      tier2Budget: this.config.tier2MaxTokens,
      forceTier: options.forceTier ?? null,
    };
    const packet = buildGenerateContext(
      card,
      chosenMode,
      level,
      weaknesses,
      baselineTokens,
      buildArgs,
    );
    const res = await this.provider.complete(packet, "generate");
    this.logTokens("generate", packet, res);

    const data = parseJsonStrict(res.content);
    const question: ReviewQuestion = {
      question: String(data.q ?? "").trim(),
      hint: String(data.hint ?? "").trim(),
      focus: String(data.focus ?? "").trim(),
      isExtension: Boolean(data.is_extension ?? false),
    };
    return {
      card,
      mode: chosenMode,
      level,
      packet,
      question,
      llmResult: res,
    };
  }

  async evaluateAnswer(
    turn: GeneratedTurn,
    userAnswer: string,
    forceTier?: number | null,
  ): Promise<EvaluatedTurn> {
    const baselineTokens = this.store.getDocTotalTokens(turn.card.docPath);
    const packet = buildEvaluateContext(
      turn.card,
      turn.mode,
      turn.level,
      turn.question.question,
      userAnswer,
      baselineTokens,
      {
        tier1Budget: this.config.tier1MaxTokens,
        tier2Budget: this.config.tier2MaxTokens,
        forceTier: forceTier ?? null,
      },
    );
    const res = await this.provider.complete(packet, "evaluate");
    this.logTokens("evaluate", packet, res);

    const data = parseJsonStrict(res.content);
    const rating = Math.max(1, Math.min(4, parseInt(String(data.rating ?? 2), 10) || 2));
    const evaluation: ReviewEvaluation = {
      rating,
      verdict: String(data.verdict ?? "").trim(),
      gap: String(data.gap ?? "").trim(),
      followup: String(data.followup ?? "").trim(),
    };

    const newFsrs = this.scheduler.review(turn.card.fsrs, rating);
    const newLevel = nextDifficultyLevel(turn.level, rating);
    this.store.updateCardAfterReview({
      cardId: turn.card.cardId,
      newFsrs,
      newLevel,
      mode: turn.mode,
      oldLevel: turn.level,
      rating,
      question: turn.question.question,
      userAnswer,
      verdict: evaluation.verdict,
      gap: evaluation.gap,
    });

    const dueDays = rating === 1 ? 0.25 : this.scheduler.nextIntervalDays(newFsrs.stability);
    return {
      evaluation,
      newLevel,
      nextDueDays: pyRound(dueDays, 2),
      packet,
      llmResult: res,
    };
  }
}
