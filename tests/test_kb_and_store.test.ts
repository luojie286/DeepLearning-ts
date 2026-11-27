/**
 * 知识库与存储测试：复刻原 Python 版 tests/test_kb_and_store.py。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { auditKnowledgeBase } from "../src/kb/organizer.ts";
import { parseFile } from "../src/kb/parser.ts";
import { StudyStore } from "../src/kb/store.ts";

function makeTempWorkspace(): { root: string; notesDir: string; dbPath: string; cleanup: () => void } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "study-agent-ts-"));
  const notesDir = path.join(root, "notes");
  fs.mkdirSync(notesDir, { recursive: true });
  return {
    root,
    notesDir,
    dbPath: path.join(root, "study.db"),
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}

test("parse markdown and incremental ingest preserves FSRS", () => {
  const ws = makeTempWorkspace();
  try {
    const mdFile = path.join(ws.notesDir, "theory", "os.md");
    fs.mkdirSync(path.dirname(mdFile), { recursive: true });
    fs.writeFileSync(
      mdFile,
      "---\n" +
        "title: OS Memory\n" +
        "domain: theory\n" +
        "tags: [os, paging]\n" +
        "priority: high\n" +
        "---\n\n" +
        "# OS Memory\n\n" +
        "## Paging\n" +
        "- Multi-level page table saves memory for sparse address spaces.\n" +
        "- Trade-off: requires TLB to avoid multiple memory accesses.\n\n" +
        "## Copy on Write\n" +
        "- fork() shares physical pages as read-only until write triggers page fault.\n",
      "utf-8",
    );

    const store = new StudyStore(ws.dbPath);
    try {
      const s1 = store.ingestDirectory(ws.notesDir);
      assert.equal(s1.scannedFiles, 1);
      assert.equal(s1.updatedFiles, 1);
      assert.equal(s1.cardsAdded, 2);

      // 第二次 ingest 跳过未变更文件
      const s2 = store.ingestDirectory(ws.notesDir);
      assert.equal(s2.skippedUnchangedFiles, 1);
      assert.equal(s2.updatedFiles, 0);

      // 模拟 Paging 卡的复习进度
      const cards = store.listCards();
      const pagingCard = cards.find((c) => c.breadcrumb.includes("Paging"))!;
      assert.ok(pagingCard);
      store.updateCardAfterReview({
        cardId: pagingCard.cardId,
        newFsrs: { stability: 5.5, difficulty: 4.2, reps: 2, lapses: 0, lastReviewAt: null, dueAt: null },
        newLevel: 3,
        mode: "bagu",
        oldLevel: 2,
        rating: 3,
        question: "Q",
        userAnswer: "A",
        verdict: "Good",
        gap: "",
      });

      // 仅修改第二小节；Paging 卡的 FSRS 状态必须保留
      fs.appendFileSync(mdFile, "\n- Extra COW note about Redis BGSAVE.\n", "utf-8");
      const s3 = store.ingestDirectory(ws.notesDir);
      assert.equal(s3.cardsPreserved, 1);
      assert.equal(s3.cardsUpdated, 1);

      const reloaded = store.getCard(pagingCard.cardId);
      assert.ok(reloaded);
      assert.equal(reloaded.level, 3);
      assert.ok(Math.abs(reloaded.fsrs.stability - 5.5) < 5e-4);

      // FTS5 与中英文检索
      const hits = store.searchCards("TLB");
      assert.equal(hits.length, 1);
      assert.equal(hits[0]!.cardId, pagingCard.cardId);
    } finally {
      store.close();
    }
  } finally {
    ws.cleanup();
  }
});

test("parse ipynb and code files", () => {
  const ws = makeTempWorkspace();
  try {
    const nbFile = path.join(ws.notesDir, "algorithms", "dp.ipynb");
    fs.mkdirSync(path.dirname(nbFile), { recursive: true });
    const nbData = {
      cells: [
        {
          cell_type: "markdown",
          source: ["# Interval DP\n", "## Transition\n", "Loop by length."],
        },
        { cell_type: "code", source: ["dp = [[0]*n for _ in range(n)]\n"] },
      ],
    };
    fs.writeFileSync(nbFile, JSON.stringify(nbData), "utf-8");
    const doc = parseFile(nbFile, ws.notesDir);
    assert.equal(doc.domain, "algorithm");
    assert.ok(doc.sections.length >= 1);

    const pyFile = path.join(ws.notesDir, "syntax", "closure.py");
    fs.mkdirSync(path.dirname(pyFile), { recursive: true });
    fs.writeFileSync(pyFile, "funcs = [lambda i=i: i for i in range(3)]\n", "utf-8");
    const pyDoc = parseFile(pyFile, ws.notesDir);
    assert.equal(pyDoc.domain, "syntax");
  } finally {
    ws.cleanup();
  }
});

test("audit detects issues", () => {
  const ws = makeTempWorkspace();
  try {
    // 缺少 frontmatter 的短占位文件
    fs.writeFileSync(path.join(ws.notesDir, "random.md"), "short note", "utf-8");
    // 无二级标题切分的超大单体文件
    fs.writeFileSync(path.join(ws.notesDir, "big.md"), "# Huge\n" + "a".repeat(3500), "utf-8");
    const report = auditKnowledgeBase(ws.notesDir);
    assert.equal(report.totalFiles, 2);
    const msgs = report.issues.map((i) => i.message).join(" ");
    assert.ok(msgs.includes("内容过短"));
    assert.ok(msgs.includes("单文件较大"));
    assert.ok(msgs.includes("非标准目录"));
  } finally {
    ws.cleanup();
  }
});
