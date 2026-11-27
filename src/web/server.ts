/**
 * 本地 Web 服务：对应原 Python 版 study_agent/web/server.py。
 * 提供 REST API（知识库/复习/基准）与静态前端托管（src/web/static）。
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

import { runTokenBenchmark } from "../benchmark/runner.ts";
import type { AppConfig } from "../config.ts";
import { ReviewEngine, type GeneratedTurn } from "../engine/reviewer.ts";
import { auditKnowledgeBase } from "../kb/organizer.ts";
import { StudyStore, type IngestSummary } from "../kb/store.ts";
import type { KnowledgeCard, Domain, ReviewMode } from "../models.ts";
import { FSRSScheduler, selectReviewQueue } from "../scheduler/fsrs.ts";
import { pyRound } from "../util.ts";

const STATIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "static");

interface WebAppState {
  config: AppConfig;
  offline: boolean;
  activeTurns: Map<string, GeneratedTurn>;
}

function createState(config: AppConfig, offline: boolean): WebAppState {
  return {
    config,
    offline: offline || !config.llmApiKey,
    activeTurns: new Map(),
  };
}

function openStore(state: WebAppState): StudyStore {
  return new StudyStore(state.config.dbPath);
}

const MIME_TYPES: Record<string, string> = {
  ".js": "application/javascript",
  ".mjs": "application/javascript",
  ".css": "text/css",
  ".html": "text/html",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

function sendJson(res: http.ServerResponse, payload: unknown, status = 200): void {
  const body = Buffer.from(JSON.stringify(payload), "utf-8");
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": String(body.length),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function sendFile(res: http.ServerResponse, filePath: string): void {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    sendJson(res, { error: "Not found" }, 404);
    return;
  }
  const content = fs.readFileSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  let ctype = MIME_TYPES[ext] ?? "application/octet-stream";
  if (ctype.startsWith("text/") || ctype === "application/javascript" || ctype === "application/json") {
    ctype = `${ctype}; charset=utf-8`;
  }
  res.writeHead(200, { "Content-Type": ctype, "Content-Length": String(content.length) });
  res.end(content);
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const length = parseInt(req.headers["content-length"] ?? "0", 10) || 0;
    if (length <= 0) {
      resolve({});
      return;
    }
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf-8");
      try {
        resolve(raw.trim() ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function ingestSummaryToJson(summary: IngestSummary): Record<string, unknown> {
  return {
    scanned_files: summary.scannedFiles,
    skipped_unchanged_files: summary.skippedUnchangedFiles,
    updated_files: summary.updatedFiles,
    deleted_files: summary.deletedFiles,
    cards_added: summary.cardsAdded,
    cards_updated: summary.cardsUpdated,
    cards_preserved: summary.cardsPreserved,
    total_cards: summary.totalCards,
    total_raw_tokens: summary.totalRawTokens,
    total_distilled_tokens: summary.totalDistilledTokens,
  };
}

function cardToJson(store: StudyStore, c: KnowledgeCard): Record<string, unknown> {
  return {
    card_id: c.cardId,
    doc_path: c.docPath,
    breadcrumb: c.breadcrumb,
    domain: c.domain,
    tags: c.tags,
    priority: c.priority,
    level: c.level,
    distilled_tokens: c.distilledTokens,
    raw_tokens: c.rawTokens,
    distilled_text: c.distilledText,
    raw_text: c.rawText,
    reps: c.fsrs.reps,
    lapses: c.fsrs.lapses,
    stability: pyRound(c.fsrs.stability, 2),
    difficulty: pyRound(c.fsrs.difficulty, 2),
    due_at: c.fsrs.dueAt ? c.fsrs.dueAt.toISOString() : null,
    weaknesses: store.getUnresolvedWeaknesses(c.cardId, 3),
  };
}

function handleStats(state: WebAppState, res: http.ServerResponse): void {
  const store = openStore(state);
  let stats: Record<string, any>;
  try {
    if (store.listCards().length === 0 && fs.existsSync(state.config.notesDir)) {
      store.ingestDirectory(state.config.notesDir, state.config.tier1MaxTokens);
    }
    stats = store.getStats() as Record<string, any>;
  } finally {
    store.close();
  }

  stats.config = {
    notes_dir: state.config.notesDir,
    backend: state.offline ? "offline-mock" : state.config.llmBaseUrl,
    cheap_model: state.config.cheapModel,
    strong_model: state.config.strongModel,
    tier1_max_tokens: state.config.tier1MaxTokens,
    tier2_max_tokens: state.config.tier2MaxTokens,
    desired_retention: state.config.desiredRetention,
  };
  sendJson(res, stats);
}

function handleIngest(state: WebAppState, res: http.ServerResponse): void {
  const store = openStore(state);
  try {
    const summary = store.ingestDirectory(state.config.notesDir, state.config.tier1MaxTokens);
    sendJson(res, ingestSummaryToJson(summary));
  } finally {
    store.close();
  }
}

function handleAudit(state: WebAppState, res: http.ServerResponse): void {
  const report = auditKnowledgeBase(state.config.notesDir);
  sendJson(res, {
    total_files: report.totalFiles,
    total_sections: report.totalSections,
    domain_distribution: report.domainDistribution,
    issues: report.issues.map((i) => ({
      severity: i.severity,
      path: i.path,
      message: i.message,
      suggestion: i.suggestion,
    })),
  });
}

function handleCards(
  state: WebAppState,
  res: http.ServerResponse,
  domainStr: string | null,
  query: string,
): void {
  const store = openStore(state);
  try {
    let cards: KnowledgeCard[];
    if (query) {
      cards = store.searchCards(query, 30);
      if (domainStr) {
        cards = cards.filter((c) => c.domain === domainStr);
      }
    } else {
      cards = store.listCards(domainStr as Domain | null);
    }
    const items = cards.map((c) => cardToJson(store, c));
    sendJson(res, { cards: items, total: items.length });
  } finally {
    store.close();
  }
}

async function handleReviewNext(
  state: WebAppState,
  res: http.ServerResponse,
  body: Record<string, unknown>,
): Promise<void> {
  const domainStr = (body.domain as string) || null;
  const modeStr = (body.mode as string) || null;
  const levelRaw = body.level ?? null;
  const cardId = (body.card_id as string) || null;
  const excludeIds = new Set<string>((body.exclude_ids as string[]) ?? []);

  const store = openStore(state);
  try {
    let card: KnowledgeCard | null;
    if (cardId) {
      card = store.getCard(cardId);
      if (!card) {
        sendJson(res, { error: "Card not found" }, 404);
        return;
      }
    } else {
      const cards = store.listCards(domainStr as Domain | null);
      if (cards.length === 0) {
        sendJson(res, { error: "No cards available. Run ingest first." }, 400);
        return;
      }
      const filtered = cards.filter((c) => !excludeIds.has(c.cardId));
      const pool = filtered.length > 0 ? filtered : cards;
      const scheduler = new FSRSScheduler(undefined, state.config.desiredRetention);
      const queue = selectReviewQueue(pool, scheduler, 1, true);
      card = queue[0]!;
    }

    const overrideLevel = levelRaw ? parseInt(String(levelRaw), 10) : null;
    const engine = new ReviewEngine(store, state.config, null, state.offline);
    const turn = await engine.generateQuestion(card, {
      mode: (modeStr as ReviewMode | null) ?? null,
      overrideLevel,
    });
    const weaknesses = store.getUnresolvedWeaknesses(card.cardId, 2);

    const turnId = crypto.randomBytes(6).toString("hex");
    state.activeTurns.set(turnId, turn);
    // 防止无限增长
    if (state.activeTurns.size > 50) {
      const oldestKey = state.activeTurns.keys().next().value;
      if (oldestKey !== undefined) {
        state.activeTurns.delete(oldestKey);
      }
    }

    const pkt = turn.packet;
    const totalIn = pkt.prefixTokens + pkt.suffixTokens;
    const savingsPct = pyRound(
      Math.max(0.0, (1.0 - totalIn / Math.max(1, pkt.baselineFullDocTokens)) * 100.0),
      1,
    );
    sendJson(res, {
      turn_id: turnId,
      card: {
        card_id: card.cardId,
        breadcrumb: card.breadcrumb,
        doc_path: card.docPath,
        domain: card.domain,
        tags: card.tags,
        level: turn.level,
        weaknesses,
      },
      mode: turn.mode,
      question: {
        q: turn.question.question,
        hint: turn.question.hint,
        focus: turn.question.focus,
        is_extension: turn.question.isExtension,
      },
      telemetry: {
        tier_used: pkt.tierUsed,
        prefix_tokens: pkt.prefixTokens,
        suffix_tokens: pkt.suffixTokens,
        input_tokens: turn.llmResult.inputTokens,
        cached_tokens: turn.llmResult.cachedTokens,
        output_tokens: turn.llmResult.outputTokens,
        baseline_doc_tokens: pkt.baselineFullDocTokens,
        savings_vs_doc_pct: savingsPct,
        model_name: turn.llmResult.modelName,
        model_tier: turn.llmResult.modelTier,
      },
      context_preview: {
        static_prefix: pkt.staticPrefix,
        dynamic_suffix: pkt.dynamicSuffix,
      },
    });
  } finally {
    store.close();
  }
}

async function handleReviewSubmit(
  state: WebAppState,
  res: http.ServerResponse,
  body: Record<string, unknown>,
): Promise<void> {
  const turnId = String(body.turn_id ?? "");
  const userAnswer = String(body.answer ?? "").trim();
  const turn = state.activeTurns.get(turnId);
  if (!turn) {
    sendJson(res, { error: "Review session expired or invalid turn_id" }, 400);
    return;
  }
  state.activeTurns.delete(turnId);

  const store = openStore(state);
  try {
    const engine = new ReviewEngine(store, state.config, null, state.offline);
    const evalTurn = await engine.evaluateAnswer(turn, userAnswer);

    const ev = evalTurn.evaluation;
    sendJson(res, {
      rating: ev.rating,
      verdict: ev.verdict,
      gap: ev.gap,
      followup: ev.followup,
      old_level: turn.level,
      new_level: evalTurn.newLevel,
      next_due_days: evalTurn.nextDueDays,
      telemetry: {
        input_tokens: evalTurn.llmResult.inputTokens,
        cached_tokens: evalTurn.llmResult.cachedTokens,
        output_tokens: evalTurn.llmResult.outputTokens,
        model_name: evalTurn.llmResult.modelName,
      },
    });
  } finally {
    store.close();
  }
}

function handleBenchmark(state: WebAppState, res: http.ServerResponse, numQuestions: number): void {
  const store = openStore(state);
  try {
    if (store.listCards().length === 0) {
      store.ingestDirectory(state.config.notesDir, state.config.tier1MaxTokens);
    }
    const report = runTokenBenchmark(
      store,
      numQuestions,
      state.config.tier1MaxTokens,
      state.config.tier2MaxTokens,
    );
    sendJson(res, {
      num_questions: report.numQuestions,
      kb_total_cards: report.kbTotalCards,
      kb_total_raw_tokens: report.kbTotalRawTokens,
      kb_total_distilled_tokens: report.kbTotalDistilledTokens,
      strategies: report.strategies.map((s) => ({
        name: s.name,
        total_input_tokens: s.totalInputTokens,
        cached_input_tokens: s.cachedInputTokens,
        effective_billable_input_tokens: s.effectiveBillableInputTokens,
        total_output_tokens: s.totalOutputTokens,
        estimated_cost_usd: s.estimatedCostUsd,
        input_savings_vs_full_kb_pct: s.inputSavingsVsFullKbPct,
        effective_savings_vs_full_kb_pct: s.effectiveSavingsVsFullKbPct,
      })),
    });
  } finally {
    store.close();
  }
}

function makeRequestListener(state: WebAppState): http.RequestListener {
  return (req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    const pathname = decodeURIComponent(url.pathname);

    const route = async (): Promise<void> => {
      if (req.method === "GET") {
        if (pathname === "/api/stats") {
          handleStats(state, res);
          return;
        }
        if (pathname === "/api/audit") {
          handleAudit(state, res);
          return;
        }
        if (pathname === "/api/cards") {
          const domain = url.searchParams.get("domain") || null;
          const query = (url.searchParams.get("q") ?? "").trim();
          handleCards(state, res, domain, query);
          return;
        }
        if (pathname === "/api/benchmark") {
          let numQ = parseInt(url.searchParams.get("questions") ?? "10", 10);
          if (Number.isNaN(numQ)) {
            numQ = 10;
          }
          numQ = Math.max(4, Math.min(40, numQ));
          handleBenchmark(state, res, numQ);
          return;
        }

        // 静态资源路由
        if (pathname === "/favicon.ico") {
          res.writeHead(204, { "Content-Length": "0" });
          res.end();
          return;
        }
        if (pathname === "/" || pathname === "/index.html") {
          sendFile(res, path.join(STATIC_DIR, "index.html"));
          return;
        }
        const rel = pathname.replace(/^\/+/, "");
        const candidate = path.resolve(STATIC_DIR, rel);
        if (
          (candidate === STATIC_DIR || candidate.startsWith(STATIC_DIR + path.sep)) &&
          fs.existsSync(candidate) &&
          fs.statSync(candidate).isFile()
        ) {
          sendFile(res, candidate);
          return;
        }
        sendJson(res, { error: "Not found" }, 404);
        return;
      }

      if (req.method === "POST") {
        let body: Record<string, unknown>;
        try {
          body = await readJsonBody(req);
        } catch {
          sendJson(res, { error: "Invalid JSON body" }, 400);
          return;
        }

        if (pathname === "/api/ingest") {
          handleIngest(state, res);
          return;
        }
        if (pathname === "/api/review/next") {
          await handleReviewNext(state, res, body);
          return;
        }
        if (pathname === "/api/review/submit") {
          await handleReviewSubmit(state, res, body);
          return;
        }
        sendJson(res, { error: "Not found" }, 404);
        return;
      }

      sendJson(res, { error: "Not found" }, 404);
    };

    route().catch((err) => {
      console.error(err);
      if (!res.headersSent) {
        sendJson(res, { error: String(err) }, 500);
      } else {
        res.end();
      }
    });
  };
}

export interface WebServerOptions {
  host?: string;
  port?: number;
  offline?: boolean;
}

export function runWebServer(config: AppConfig, options: WebServerOptions = {}): http.Server {
  const host = options.host ?? "127.0.0.1";
  const port = options.port ?? 8765;
  const state = createState(config, options.offline ?? false);

  // 首次启动时初始化数据库并索引笔记
  const store = openStore(state);
  try {
    if (store.listCards().length === 0 && fs.existsSync(config.notesDir)) {
      store.ingestDirectory(config.notesDir, config.tier1MaxTokens);
    }
  } finally {
    store.close();
  }

  const server = http.createServer(makeRequestListener(state));
  server.listen(port, host, () => {
    console.log(`CS Smart Review Agent Web UI running at http://${host}:${port}`);
    console.log(`Backend: ${state.offline ? "OfflineMock (0 API Key)" : config.llmBaseUrl}`);
    console.log("Press Ctrl+C to stop.");
  });
  return server;
}
