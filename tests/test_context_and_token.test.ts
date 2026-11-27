/**
 * 上下文与 Token 估算测试：复刻原 Python 版 tests/test_context_and_token.py。
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { buildGenerateContext, decideContextTier } from "../src/context/builder.ts";
import { estimateTokens, truncateToTokens } from "../src/context/tokenizer.ts";
import type { KnowledgeCard } from "../src/models.ts";

function makeCard(overrides: Partial<KnowledgeCard>): KnowledgeCard {
  return {
    cardId: "x",
    docPath: "theory/x.md",
    breadcrumb: "Topic",
    domain: "theory",
    tags: ["os"],
    priority: "normal",
    contentHash: "h",
    distilledText: "distilled",
    rawText: "raw",
    distilledTokens: 15,
    rawTokens: 200,
    level: 1,
    fsrs: {
      stability: 0,
      difficulty: 5,
      reps: 0,
      lapses: 0,
      lastReviewAt: null,
      dueAt: null,
    },
    weaknessCount: 0,
    ...overrides,
  };
}

test("tokenizer and truncation", () => {
  const text = "操作系统多级页表与 TLB 缓存机制\n".repeat(40);
  const fullTok = estimateTokens(text);
  assert.ok(fullTok > 100);
  const trimmed = truncateToTokens(text, 60);
  assert.ok(estimateTokens(trimmed) <= 65);
});

test("tier selection rules", () => {
  assert.equal(decideContextTier("bagu", 1), 1);
  assert.equal(decideContextTier("bagu", 2), 1);
  assert.equal(decideContextTier("bagu", 3), 2);
  assert.equal(decideContextTier("project", 2), 2);
  assert.equal(decideContextTier("syntax", 2), 2);
  assert.equal(decideContextTier("english", 2), 1);
});

test("static prefix is cache-identical across cards", () => {
  const c1 = makeCard({
    cardId: "a",
    docPath: "theory/a.md",
    breadcrumb: "OS > Paging",
    priority: "high",
    contentHash: "1",
    distilledText: "distilled A",
    rawText: "raw A ".repeat(80),
  });
  const c2 = makeCard({
    cardId: "b",
    docPath: "theory/b.md",
    breadcrumb: "Net > TCP",
    contentHash: "2",
    distilledText: "distilled B",
    rawText: "raw B ".repeat(80),
    level: 2,
  });
  const p1 = buildGenerateContext(c1, "bagu", 1, [], 800);
  const p2 = buildGenerateContext(c2, "bagu", 2, ["遗漏拥塞控制"], 800);
  assert.equal(p1.staticPrefix, p2.staticPrefix);
  assert.equal(p1.tierUsed, 1);
  assert.ok(p2.dynamicSuffix.includes("遗漏拥塞控制"));
});
