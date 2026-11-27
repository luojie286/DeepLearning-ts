/**
 * FSRS 调度器测试：复刻原 Python 版 tests/test_fsrs_scheduler.py。
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import type { Domain, KnowledgeCard, Priority } from "../src/models.ts";
import {
  FSRSScheduler,
  nextDifficultyLevel,
  selectReviewQueue,
} from "../src/scheduler/fsrs.ts";

const DAY_MS = 86400000;

function dummyCard(
  cid: string,
  domain: Domain,
  priority: Priority = "normal",
  weak = 0,
): KnowledgeCard {
  return {
    cardId: cid,
    docPath: `${domain}/a.md`,
    breadcrumb: `Topic ${cid}`,
    domain,
    tags: [domain],
    priority,
    contentHash: "h",
    distilledText: "distilled",
    rawText: "raw",
    distilledTokens: 50,
    rawTokens: 150,
    level: 1,
    fsrs: {
      stability: 0,
      difficulty: 5,
      reps: 0,
      lapses: 0,
      lastReviewAt: null,
      dueAt: null,
    },
    weaknessCount: weak,
  };
}

test("retrievability at stability is 90 percent", () => {
  const sched = new FSRSScheduler();
  const r = sched.retrievability(10.0, 10.0);
  assert.ok(Math.abs(r - 0.9) < 1e-6);
});

test("first and subsequent reviews", () => {
  const sched = new FSRSScheduler();
  const t0 = new Date(Date.UTC(2026, 0, 1));
  const s0 = {
    stability: 0,
    difficulty: 5,
    reps: 0,
    lapses: 0,
    lastReviewAt: null,
    dueAt: null,
  };

  // 第一次复习：Good (3)
  const s1 = sched.review(s0, 3, t0);
  assert.equal(s1.reps, 1);
  assert.ok(s1.stability > 1.0);
  assert.ok(s1.dueAt !== null);

  // 4 天后第二次复习：Good (3) -> 稳定性显著增长
  const t1 = new Date(t0.getTime() + 4 * DAY_MS);
  const s2 = sched.review(s1, 3, t1);
  assert.equal(s2.reps, 2);
  assert.ok(s2.stability > s1.stability);

  // 10 天后第三次复习：Again (1) -> 稳定性下降且 lapses 增加
  const t2 = new Date(t1.getTime() + 10 * DAY_MS);
  const s3 = sched.review(s2, 1, t2);
  assert.equal(s3.lapses, 1);
  assert.ok(s3.stability < s2.stability);
});

test("level progression", () => {
  assert.equal(nextDifficultyLevel(1, 3), 2);
  assert.equal(nextDifficultyLevel(3, 4), 4);
  assert.equal(nextDifficultyLevel(4, 4), 4);
  assert.equal(nextDifficultyLevel(3, 2), 3);
  assert.equal(nextDifficultyLevel(3, 1), 2);
  assert.equal(nextDifficultyLevel(1, 1), 1);
});

test("interleaved queue and weakness priority", () => {
  const sched = new FSRSScheduler();
  const c1 = dummyCard("1", "theory", "high", 2);
  const c2 = dummyCard("2", "theory", "high", 1);
  const c3 = dummyCard("3", "project", "normal", 0);
  const queue = selectReviewQueue([c1, c2, c3], sched, 3, true);
  assert.equal(queue[0]!.cardId, "1");
  // 交错调度应在第二张 THEORY 卡之前选出 PROJECT 卡
  assert.equal(queue[1]!.domain, "project");
});
