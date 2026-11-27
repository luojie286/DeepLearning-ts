/**
 * SQLite FTS5 知识库存储：对应原 Python 版 study_agent/kb/store.py。
 * 使用 Node.js 内置 node:sqlite（零第三方依赖），支持：
 * - SHA-256 内容哈希增量索引，修改笔记时保留未变小节的 FSRS 记忆进度
 * - FTS5 BM25 全文检索 + LIKE 子串回退（兼容 CJK 查询）
 * - 复习日志、盲区记录与 Token 消耗账本
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";

import { distillSectionToCard } from "./card_extractor.ts";
import { discoverNoteFiles, parseFile } from "./parser.ts";
import type {
  Domain,
  FSRSState,
  KnowledgeCard,
  Priority,
  TokenUsageRecord,
} from "../models.ts";

type SqlValue = string | number | bigint | null;
type Row = Record<string, SqlValue>;

function utcNowIso(): string {
  return new Date().toISOString();
}

function parseDt(val: SqlValue): Date | null {
  if (val === null || val === undefined || val === "") {
    return null;
  }
  return new Date(String(val));
}

export function makeCardId(docPath: string, breadcrumb: string): string {
  return crypto.createHash("sha1").update(`${docPath}::${breadcrumb}`, "utf-8").digest("hex").slice(0, 16);
}

export interface IngestSummary {
  scannedFiles: number;
  skippedUnchangedFiles: number;
  updatedFiles: number;
  deletedFiles: number;
  cardsAdded: number;
  cardsUpdated: number;
  cardsPreserved: number;
  totalCards: number;
  totalRawTokens: number;
  totalDistilledTokens: number;
}

function emptyIngestSummary(): IngestSummary {
  return {
    scannedFiles: 0,
    skippedUnchangedFiles: 0,
    updatedFiles: 0,
    deletedFiles: 0,
    cardsAdded: 0,
    cardsUpdated: 0,
    cardsPreserved: 0,
    totalCards: 0,
    totalRawTokens: 0,
    totalDistilledTokens: 0,
  };
}

export interface UpdateCardAfterReviewArgs {
  cardId: string;
  newFsrs: FSRSState;
  newLevel: number;
  mode: string;
  oldLevel: number;
  rating: number;
  question: string;
  userAnswer: string;
  verdict: string;
  gap: string;
}

export class StudyStore {
  readonly dbPath: string;
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
  }

  close(): void {
    this.db.close();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS documents (
        path TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        domain TEXT NOT NULL,
        tags_json TEXT NOT NULL,
        priority TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        char_count INTEGER NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS cards (
        card_id TEXT PRIMARY KEY,
        doc_path TEXT NOT NULL,
        breadcrumb TEXT NOT NULL,
        domain TEXT NOT NULL,
        tags_json TEXT NOT NULL,
        priority TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        distilled_text TEXT NOT NULL,
        raw_text TEXT NOT NULL,
        distilled_tokens INTEGER NOT NULL,
        raw_tokens INTEGER NOT NULL,
        level INTEGER NOT NULL DEFAULT 1,
        stability REAL NOT NULL DEFAULT 0.0,
        difficulty REAL NOT NULL DEFAULT 5.0,
        reps INTEGER NOT NULL DEFAULT 0,
        lapses INTEGER NOT NULL DEFAULT 0,
        last_review_at TEXT,
        due_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS cards_fts USING fts5(
        card_id UNINDEXED,
        breadcrumb,
        distilled_text,
        raw_text,
        tags
      );

      CREATE TABLE IF NOT EXISTS weaknesses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        card_id TEXT NOT NULL,
        gap_text TEXT NOT NULL,
        resolved INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS review_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        card_id TEXT NOT NULL,
        mode TEXT NOT NULL,
        level INTEGER NOT NULL,
        rating INTEGER NOT NULL,
        question TEXT NOT NULL,
        user_answer TEXT NOT NULL,
        verdict TEXT NOT NULL,
        gap TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS token_usage (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp TEXT NOT NULL,
        operation TEXT NOT NULL,
        model_tier TEXT NOT NULL,
        model_name TEXT NOT NULL,
        mode TEXT NOT NULL,
        level INTEGER NOT NULL,
        input_tokens INTEGER NOT NULL,
        cached_tokens INTEGER NOT NULL,
        output_tokens INTEGER NOT NULL,
        baseline_tokens INTEGER NOT NULL,
        estimated_cost_usd REAL NOT NULL
      );
    `);
  }

  private all(sql: string, ...params: SqlValue[]): Row[] {
    return (this.db.prepare(sql).all(...params) as unknown as Row[]);
  }

  private get(sql: string, ...params: SqlValue[]): Row | undefined {
    return this.db.prepare(sql).get(...params) as Row | undefined;
  }

  private run(sql: string, ...params: SqlValue[]): void {
    this.db.prepare(sql).run(...params);
  }

  ingestDirectory(notesDir: string, tier1MaxTokens = 180): IngestSummary {
    const summary = emptyIngestSummary();
    const files = discoverNoteFiles(notesDir);
    summary.scannedFiles = files.length;

    const existingDocs = new Map<string, string>(
      this.all("SELECT path, content_hash FROM documents").map((r) => [String(r.path), String(r.content_hash)]),
    );
    const seenPaths = new Set<string>();
    const nowIso = utcNowIso();

    for (const filePath of files) {
      const doc = parseFile(filePath, notesDir);
      if (doc.ignored) {
        summary.skippedUnchangedFiles += 1;
        continue;
      }
      seenPaths.add(doc.path);

      if (existingDocs.get(doc.path) === doc.contentHash) {
        summary.skippedUnchangedFiles += 1;
        continue;
      }

      summary.updatedFiles += 1;
      this.run(
        `INSERT INTO documents (path, title, domain, tags_json, priority, content_hash, char_count, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(path) DO UPDATE SET
           title=excluded.title,
           domain=excluded.domain,
           tags_json=excluded.tags_json,
           priority=excluded.priority,
           content_hash=excluded.content_hash,
           char_count=excluded.char_count,
           updated_at=excluded.updated_at`,
        doc.path,
        doc.title,
        doc.domain,
        JSON.stringify(doc.tags),
        doc.priority,
        doc.contentHash,
        doc.charCount,
        nowIso,
      );

      const existingCards = new Map<string, string>(
        this.all("SELECT card_id, content_hash FROM cards WHERE doc_path = ?", doc.path).map((r) => [
          String(r.card_id),
          String(r.content_hash),
        ]),
      );
      const newCardIds = new Set<string>();

      for (const section of doc.sections) {
        const cid = makeCardId(doc.path, section.breadcrumb);
        newCardIds.add(cid);
        if (existingCards.get(cid) === section.contentHash) {
          summary.cardsPreserved += 1;
          continue;
        }

        const { distilled, distilledTokens, rawTokens } = distillSectionToCard(
          section,
          doc.domain,
          tier1MaxTokens,
        );
        const tagsJson = JSON.stringify(doc.tags);
        const tagsStr = doc.tags.join(" ");

        if (existingCards.has(cid)) {
          summary.cardsUpdated += 1;
          // 更新卡片文本时保留 FSRS 进度与掌握等级
          this.run(
            `UPDATE cards SET
               breadcrumb=?, domain=?, tags_json=?, priority=?,
               content_hash=?, distilled_text=?, raw_text=?,
               distilled_tokens=?, raw_tokens=?, updated_at=?
             WHERE card_id=?`,
            section.breadcrumb,
            doc.domain,
            tagsJson,
            doc.priority,
            section.contentHash,
            distilled,
            section.rawText,
            distilledTokens,
            rawTokens,
            nowIso,
            cid,
          );
          this.run("DELETE FROM cards_fts WHERE card_id = ?", cid);
        } else {
          summary.cardsAdded += 1;
          this.run(
            `INSERT INTO cards (
               card_id, doc_path, breadcrumb, domain, tags_json, priority,
               content_hash, distilled_text, raw_text, distilled_tokens, raw_tokens,
               level, stability, difficulty, reps, lapses, last_review_at, due_at,
               created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0.0, 5.0, 0, 0, NULL, ?, ?, ?)`,
            cid,
            doc.path,
            section.breadcrumb,
            doc.domain,
            tagsJson,
            doc.priority,
            section.contentHash,
            distilled,
            section.rawText,
            distilledTokens,
            rawTokens,
            nowIso,
            nowIso,
            nowIso,
          );
        }

        this.run(
          "INSERT INTO cards_fts (card_id, breadcrumb, distilled_text, raw_text, tags) VALUES (?, ?, ?, ?, ?)",
          cid,
          section.breadcrumb,
          distilled,
          section.rawText,
          tagsStr,
        );
      }

      // 清理本文档中已删除小节对应的卡片
      for (const staleCid of [...existingCards.keys()].filter((c) => !newCardIds.has(c))) {
        this.run("DELETE FROM cards WHERE card_id = ?", staleCid);
        this.run("DELETE FROM cards_fts WHERE card_id = ?", staleCid);
      }
    }

    // 清理磁盘上已删除文档对应的卡片
    for (const deletedPath of [...existingDocs.keys()].filter((p) => !seenPaths.has(p))) {
      summary.deletedFiles += 1;
      const cids = this.all("SELECT card_id FROM cards WHERE doc_path = ?", deletedPath).map((r) =>
        String(r.card_id),
      );
      for (const cid of cids) {
        this.run("DELETE FROM cards_fts WHERE card_id = ?", cid);
      }
      this.run("DELETE FROM cards WHERE doc_path = ?", deletedPath);
      this.run("DELETE FROM documents WHERE path = ?", deletedPath);
    }

    const totals = this.get(
      "SELECT COUNT(*) AS cnt, COALESCE(SUM(raw_tokens),0) AS rt, COALESCE(SUM(distilled_tokens),0) AS dt FROM cards",
    )!;
    summary.totalCards = Number(totals.cnt);
    summary.totalRawTokens = Number(totals.rt);
    summary.totalDistilledTokens = Number(totals.dt);
    return summary;
  }

  private rowToCard(row: Row): KnowledgeCard {
    const weakCnt = this.get(
      "SELECT COUNT(*) AS c FROM weaknesses WHERE card_id = ? AND resolved = 0",
      String(row.card_id),
    )!;
    return {
      cardId: String(row.card_id),
      docPath: String(row.doc_path),
      breadcrumb: String(row.breadcrumb),
      domain: String(row.domain) as Domain,
      tags: JSON.parse(String(row.tags_json)) as string[],
      priority: String(row.priority) as Priority,
      contentHash: String(row.content_hash),
      distilledText: String(row.distilled_text),
      rawText: String(row.raw_text),
      distilledTokens: Number(row.distilled_tokens),
      rawTokens: Number(row.raw_tokens),
      level: Number(row.level),
      fsrs: {
        stability: Number(row.stability),
        difficulty: Number(row.difficulty),
        reps: Number(row.reps),
        lapses: Number(row.lapses),
        lastReviewAt: parseDt(row.last_review_at),
        dueAt: parseDt(row.due_at),
      },
      weaknessCount: Number(weakCnt.c),
    };
  }

  listCards(domain?: Domain | null): KnowledgeCard[] {
    const rows = domain
      ? this.all("SELECT * FROM cards WHERE domain = ? ORDER BY due_at ASC", domain)
      : this.all("SELECT * FROM cards ORDER BY due_at ASC");
    return rows.map((r) => this.rowToCard(r));
  }

  getCard(cardId: string): KnowledgeCard | null {
    const row = this.get("SELECT * FROM cards WHERE card_id = ?", cardId);
    return row ? this.rowToCard(row) : null;
  }

  getDocTotalTokens(docPath: string): number {
    const row = this.get(
      "SELECT COALESCE(SUM(raw_tokens), 0) AS t FROM cards WHERE doc_path = ?",
      docPath,
    )!;
    return Number(row.t);
  }

  getKbTotalTokens(): number {
    const row = this.get("SELECT COALESCE(SUM(raw_tokens), 0) AS t FROM cards")!;
    return Number(row.t);
  }

  /** 零 Token 本地 BM25 检索（FTS5），CJK 子串查询自动回退 LIKE。 */
  searchCards(query: string, limit = 5): KnowledgeCard[] {
    const safeQ = query.replace(/"/g, "").trim();
    if (!safeQ) {
      return [];
    }
    try {
      const rows = this.all(
        `SELECT c.* FROM cards_fts f
         JOIN cards c ON c.card_id = f.card_id
         WHERE cards_fts MATCH ?
         ORDER BY bm25(cards_fts)
         LIMIT ?`,
        safeQ,
        limit,
      );
      if (rows.length > 0) {
        return rows.map((r) => this.rowToCard(r));
      }
    } catch {
      // FTS5 查询语法错误时回退到子串搜索
    }

    // 回退子串搜索（处理无自定义分词器的中文查询）
    const likePat = `%${safeQ}%`;
    const rows = this.all(
      `SELECT * FROM cards
       WHERE breadcrumb LIKE ? OR distilled_text LIKE ? OR raw_text LIKE ? OR tags_json LIKE ?
       LIMIT ?`,
      likePat,
      likePat,
      likePat,
      likePat,
      limit,
    );
    return rows.map((r) => this.rowToCard(r));
  }

  getUnresolvedWeaknesses(cardId: string, limit = 2): string[] {
    const rows = this.all(
      `SELECT gap_text FROM weaknesses
       WHERE card_id = ? AND resolved = 0
       ORDER BY id DESC LIMIT ?`,
      cardId,
      limit,
    );
    return rows.map((r) => String(r.gap_text));
  }

  updateCardAfterReview(args: UpdateCardAfterReviewArgs): void {
    const nowIso = utcNowIso();
    this.run(
      `UPDATE cards SET
         level=?, stability=?, difficulty=?, reps=?, lapses=?,
         last_review_at=?, due_at=?, updated_at=?
       WHERE card_id=?`,
      args.newLevel,
      args.newFsrs.stability,
      args.newFsrs.difficulty,
      args.newFsrs.reps,
      args.newFsrs.lapses,
      args.newFsrs.lastReviewAt ? args.newFsrs.lastReviewAt.toISOString() : nowIso,
      args.newFsrs.dueAt ? args.newFsrs.dueAt.toISOString() : nowIso,
      nowIso,
      args.cardId,
    );
    this.run(
      `INSERT INTO review_logs (card_id, mode, level, rating, question, user_answer, verdict, gap, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args.cardId,
      args.mode,
      args.oldLevel,
      args.rating,
      args.question,
      args.userAnswer,
      args.verdict,
      args.gap,
      nowIso,
    );
    if (args.rating <= 2 && args.gap.trim()) {
      this.run(
        "INSERT INTO weaknesses (card_id, gap_text, resolved, created_at) VALUES (?, ?, 0, ?)",
        args.cardId,
        args.gap.trim().slice(0, 120),
        nowIso,
      );
    } else if (args.rating >= 3) {
      // 展现掌握后消解最旧的一条未解决盲区
      const oldest = this.get(
        "SELECT id FROM weaknesses WHERE card_id = ? AND resolved = 0 ORDER BY id ASC LIMIT 1",
        args.cardId,
      );
      if (oldest) {
        this.run("UPDATE weaknesses SET resolved = 1 WHERE id = ?", Number(oldest.id));
      }
    }
  }

  recordTokenUsage(rec: TokenUsageRecord): void {
    this.run(
      `INSERT INTO token_usage (
         timestamp, operation, model_tier, model_name, mode, level,
         input_tokens, cached_tokens, output_tokens, baseline_tokens, estimated_cost_usd
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      utcNowIso(),
      rec.operation,
      rec.modelTier,
      rec.modelName,
      rec.mode,
      rec.level,
      rec.inputTokens,
      rec.cachedTokens,
      rec.outputTokens,
      rec.baselineTokens,
      rec.estimatedCostUsd,
    );
  }

  getStats(): Record<string, unknown> {
    const nowIso = utcNowIso();
    const totalCards = Number(this.get("SELECT COUNT(*) AS c FROM cards")!.c);
    const dueCards = Number(
      this.get("SELECT COUNT(*) AS c FROM cards WHERE due_at IS NULL OR due_at <= ?", nowIso)!.c,
    );
    const domainRows = this.all(
      `SELECT domain, COUNT(*) AS cnt, AVG(level) AS avg_lvl,
              SUM(distilled_tokens) AS dt, SUM(raw_tokens) AS rt
       FROM cards GROUP BY domain ORDER BY domain`,
    );
    const tokenRow = this.get(
      `SELECT COUNT(*) AS calls,
              COALESCE(SUM(input_tokens), 0) AS inp,
              COALESCE(SUM(cached_tokens), 0) AS cached,
              COALESCE(SUM(output_tokens), 0) AS outp,
              COALESCE(SUM(baseline_tokens), 0) AS base,
              COALESCE(SUM(estimated_cost_usd), 0.0) AS cost
       FROM token_usage`,
    )!;
    const weakCnt = Number(this.get("SELECT COUNT(*) AS c FROM weaknesses WHERE resolved = 0")!.c);
    const reviewCnt = Number(this.get("SELECT COUNT(*) AS c FROM review_logs")!.c);

    return {
      total_cards: totalCards,
      due_cards: dueCards,
      unresolved_weaknesses: weakCnt,
      total_reviews: reviewCnt,
      domains: domainRows.map((r) => ({
        domain: String(r.domain),
        cards: Number(r.cnt),
        avg_level: Math.round(Number(r.avg_lvl) * 100) / 100,
        distilled_tokens: Number(r.dt ?? 0),
        raw_tokens: Number(r.rt ?? 0),
      })),
      tokens: {
        calls: Number(tokenRow.calls),
        input_tokens: Number(tokenRow.inp),
        cached_tokens: Number(tokenRow.cached),
        output_tokens: Number(tokenRow.outp),
        baseline_tokens: Number(tokenRow.base),
        estimated_cost_usd: Math.round(Number(tokenRow.cost) * 1e6) / 1e6,
      },
    };
  }
}
