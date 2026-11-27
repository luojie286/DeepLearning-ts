/**
 * 端到端复习流与基准测试：复刻原 Python 版 tests/test_review_flow_and_benchmark.py。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { runTokenBenchmark } from "../src/benchmark/runner.ts";
import type { AppConfig } from "../src/config.ts";
import { ReviewEngine } from "../src/engine/reviewer.ts";
import { StudyStore } from "../src/kb/store.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function makeConfig(dbPath: string): AppConfig {
  return {
    workspaceRoot: repoRoot,
    notesDir: path.join(repoRoot, "notes"),
    dbPath,
    llmApiKey: "",
    llmBaseUrl: "https://api.openai.com/v1",
    cheapModel: "gpt-4o-mini",
    strongModel: "gpt-4o",
    tier1MaxTokens: 180,
    tier2MaxTokens: 380,
    desiredRetention: 0.9,
  };
}

test("end-to-end review and weakness cycle", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "study-agent-e2e-"));
  const config = makeConfig(path.join(tmp, "test.db"));
  const store = new StudyStore(config.dbPath);
  store.ingestDirectory(config.notesDir);
  try {
    const engine = new ReviewEngine(store, config, null, true);
    const projCards = store.listCards("project");
    assert.ok(projCards.length >= 1);
    const card = projCards[0]!;

    // 1. 错误回答 -> 记录盲区，rating=1
    const t1 = await engine.generateQuestion(card, { mode: "project" });
    const e1 = await engine.evaluateAnswer(t1, "不知道");
    assert.equal(e1.evaluation.rating, 1);
    assert.ok(e1.evaluation.gap);
    const weaknesses = store.getUnresolvedWeaknesses(card.cardId);
    assert.equal(weaknesses.length, 1);

    // 2. 无关回答不应误得高分（无关键词泄漏）
    const reloaded = store.getCard(card.cardId);
    assert.ok(reloaded);
    const t2 = await engine.generateQuestion(reloaded, { mode: "project" });
    assert.ok(t2.packet.dynamicSuffix.includes("历史盲区"));
    const e2 = await engine.evaluateAnswer(t2, "今天天气不错我随便写一段无关内容");
    assert.ok(e2.evaluation.rating <= 2);

    // 3. 涵盖真实项目术语的好回答应消解盲区并升级掌握等级
    const reloaded2 = store.getCard(card.cardId);
    assert.ok(reloaded2);
    const t3 = await engine.generateQuestion(reloaded2, { mode: "project" });
    const e3 = await engine.evaluateAnswer(
      t3,
      "使用 Raft 强 Leader 降低工程复杂度，底层选 RocksDB 利用 LSM-Tree 顺序写吞吐，" +
        "并通过 ReadIndex 心跳防脑裂与 Group Commit 合并 fsync 提升 QPS。",
    );
    assert.ok(e3.evaluation.rating >= 3);
    assert.equal(e3.newLevel, 2);

    const stats = store.getStats() as { tokens: { calls: number } };
    assert.equal(stats.tokens.calls, 6);
  } finally {
    store.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("benchmark shows major token savings", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "study-agent-bench-"));
  const config = makeConfig(path.join(tmp, "test.db"));
  const store = new StudyStore(config.dbPath);
  store.ingestDirectory(config.notesDir);
  try {
    const report = runTokenBenchmark(store, 10);
    assert.equal(report.strategies.length, 4);
    const ours = report.strategies[report.strategies.length - 1]!;
    const rag = report.strategies[2]!;
    assert.ok(ours.effectiveSavingsVsFullKbPct > 85.0);
    assert.ok(ours.effectiveBillableInputTokens < rag.effectiveBillableInputTokens);
    assert.ok(ours.estimatedCostUsd < rag.estimatedCostUsd);
  } finally {
    store.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
