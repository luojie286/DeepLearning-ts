/**
 * Token 效率对比实验：对应原 Python 版 study_agent/benchmark/runner.py。
 * 在真实知识库上量化对比 4 种上下文工程策略的 Token 与成本。
 */
import { buildEvaluateContext, buildGenerateContext } from "../context/builder.ts";
import { estimateTokens } from "../context/tokenizer.ts";
import { chooseModelTier, estimateCostUsd } from "../engine/llm.ts";
import type { StudyStore } from "../kb/store.ts";
import { DOMAIN_DEFAULT_MODE, type KnowledgeCard } from "../models.ts";
import { pyRound } from "../util.ts";

export interface StrategyResult {
  name: string;
  totalInputTokens: number;
  cachedInputTokens: number;
  effectiveBillableInputTokens: number;
  totalOutputTokens: number;
  estimatedCostUsd: number;
  inputSavingsVsFullKbPct: number;
  effectiveSavingsVsFullKbPct: number;
}

export interface BenchmarkReport {
  numQuestions: number;
  kbTotalCards: number;
  kbTotalRawTokens: number;
  kbTotalDistilledTokens: number;
  strategies: StrategyResult[];
}

export function runTokenBenchmark(
  store: StudyStore,
  numQuestions = 10,
  tier1Budget = 180,
  tier2Budget = 380,
): BenchmarkReport {
  const cards = store.listCards();
  if (cards.length === 0) {
    throw new Error("Knowledge base is empty. Run `ingest` first.");
  }

  const kbRawTokens = store.getKbTotalTokens();
  const kbDistilledTokens = cards.reduce((sum, c) => sum + c.distilledTokens, 0);

  // 构建确定性的卡片轮换与渐进难度（L1 -> L2 -> L3）
  const sessionPlan: Array<[KnowledgeCard, number]> = [];
  for (let i = 0; i < numQuestions; i++) {
    const card = cards[i % cards.length]!;
    const level = 1 + Math.floor(i / Math.max(1, Math.floor(cards.length / 2))) % 3;
    sessionPlan.push([card, level]);
  }

  const sampleUserAnswer =
    "核心机制是通过分层结构减少开销，同时需要注意并发一致性、边界条件和性能权衡。";
  const ansTokens = estimateTokens(sampleUserAnswer);

  // 冗长对话基线每轮约 220 output token；紧凑 JSON 约 95
  const verboseOutPerCall = 210;
  const compactOutPerCall = 90;
  const naiveSysTokens = 180;

  // --- 策略 A: 朴素全量知识库对话（O(N^2) 历史） ---
  let aIn = 0;
  let aOut = 0;
  let historyTokens = 0;
  for (let i = 0; i < sessionPlan.length; i++) {
    // 出题调用
    aIn += naiveSysTokens + kbRawTokens + historyTokens + 25;
    aOut += verboseOutPerCall;
    historyTokens += verboseOutPerCall;
    // 判题调用
    aIn += naiveSysTokens + kbRawTokens + historyTokens + ansTokens + 20;
    aOut += verboseOutPerCall;
    historyTokens += ansTokens + verboseOutPerCall;
  }

  // --- 策略 B: 当前整篇文件 + 对话历史 ---
  let bIn = 0;
  let bOut = 0;
  let bHist = 0;
  for (const [card] of sessionPlan) {
    const docTokens = store.getDocTotalTokens(card.docPath);
    bIn += naiveSysTokens + docTokens + bHist + 25;
    bOut += verboseOutPerCall;
    bHist += verboseOutPerCall;
    bIn += naiveSysTokens + docTokens + bHist + ansTokens + 20;
    bOut += verboseOutPerCall;
    bHist += ansTokens + verboseOutPerCall;
  }

  // --- 策略 C: 朴素 RAG（Top-3 原始切片、无状态、冗长输出） ---
  let cIn = 0;
  let cOut = 0;
  const avgRawChunk = Math.floor(kbRawTokens / Math.max(1, cards.length));
  for (const [card] of sessionPlan) {
    // 取当前切片 + 2 个相邻切片
    const ragChunksTokens = card.rawTokens + 2 * avgRawChunk;
    cIn += naiveSysTokens + ragChunksTokens + 30;
    cOut += verboseOutPerCall;
    cIn += naiveSysTokens + ragChunksTokens + ansTokens + 45;
    cOut += verboseOutPerCall;
  }

  // --- 策略 D: 本方案（3 层卡片 + 状态外部化 + Prompt Cache + 模型分层路由） ---
  let dIn = 0;
  let dCached = 0;
  let dOut = 0;
  let dCost = 0.0;
  const seenPrefixes = new Set<string>();

  for (const [card, lvl] of sessionPlan) {
    const mode = DOMAIN_DEFAULT_MODE[card.domain];
    const docTokens = store.getDocTotalTokens(card.docPath);
    // 出题上下文包
    const gPkt = buildGenerateContext(
      card,
      mode,
      lvl,
      lvl >= 2 ? ["注意边界条件与性能代价"] : [],
      docTokens,
      { tier1Budget, tier2Budget },
    );
    const gCache = seenPrefixes.has(gPkt.staticPrefix) ? gPkt.prefixTokens : 0;
    seenPrefixes.add(gPkt.staticPrefix);
    dIn += gPkt.prefixTokens + gPkt.suffixTokens;
    dCached += gCache;
    dOut += compactOutPerCall;
    const gTier = chooseModelTier(mode, lvl, "generate");
    dCost += estimateCostUsd(gTier, gPkt.prefixTokens + gPkt.suffixTokens, gCache, compactOutPerCall);

    // 判题上下文包
    const ePkt = buildEvaluateContext(
      card,
      mode,
      lvl,
      `请分析 ${card.breadcrumb} 的核心机制与权衡？`,
      sampleUserAnswer,
      docTokens,
      { tier1Budget, tier2Budget },
    );
    const eCache = seenPrefixes.has(ePkt.staticPrefix) ? ePkt.prefixTokens : 0;
    seenPrefixes.add(ePkt.staticPrefix);
    dIn += ePkt.prefixTokens + ePkt.suffixTokens;
    dCached += eCache;
    dOut += compactOutPerCall;
    const eTier = chooseModelTier(mode, lvl, "evaluate");
    dCost += estimateCostUsd(eTier, ePkt.prefixTokens + ePkt.suffixTokens, eCache, compactOutPerCall);
  }

  // 有效计费输入假设缓存前缀享受 75% 折扣
  const eff = (totalIn: number, cached: number): number =>
    Math.trunc(pyRound(totalIn - cached + cached * 0.25, 0));

  const strategies: StrategyResult[] = [
    {
      name: "A. Naive Full-KB + Chat History",
      totalInputTokens: aIn,
      cachedInputTokens: 0,
      effectiveBillableInputTokens: aIn,
      totalOutputTokens: aOut,
      estimatedCostUsd: estimateCostUsd("strong", aIn, 0, aOut),
      inputSavingsVsFullKbPct: 0,
      effectiveSavingsVsFullKbPct: 0,
    },
    {
      name: "B. Full Current File + Chat History",
      totalInputTokens: bIn,
      cachedInputTokens: 0,
      effectiveBillableInputTokens: bIn,
      totalOutputTokens: bOut,
      estimatedCostUsd: estimateCostUsd("strong", bIn, 0, bOut),
      inputSavingsVsFullKbPct: 0,
      effectiveSavingsVsFullKbPct: 0,
    },
    {
      name: "C. Naive RAG (Top-3 Raw Chunks, Stateless)",
      totalInputTokens: cIn,
      cachedInputTokens: 0,
      effectiveBillableInputTokens: cIn,
      totalOutputTokens: cOut,
      estimatedCostUsd: estimateCostUsd("strong", cIn, 0, cOut),
      inputSavingsVsFullKbPct: 0,
      effectiveSavingsVsFullKbPct: 0,
    },
    {
      name: "D. Ours (3-Tier + External State + Cache + Routing)",
      totalInputTokens: dIn,
      cachedInputTokens: dCached,
      effectiveBillableInputTokens: eff(dIn, dCached),
      totalOutputTokens: dOut,
      estimatedCostUsd: pyRound(dCost, 6),
      inputSavingsVsFullKbPct: 0,
      effectiveSavingsVsFullKbPct: 0,
    },
  ];

  for (const s of strategies) {
    s.inputSavingsVsFullKbPct = pyRound((1.0 - s.totalInputTokens / Math.max(1, aIn)) * 100.0, 1);
    s.effectiveSavingsVsFullKbPct = pyRound(
      (1.0 - s.effectiveBillableInputTokens / Math.max(1, aIn)) * 100.0,
      1,
    );
  }

  return {
    numQuestions,
    kbTotalCards: cards.length,
    kbTotalRawTokens: kbRawTokens,
    kbTotalDistilledTokens: kbDistilledTokens,
    strategies,
  };
}
