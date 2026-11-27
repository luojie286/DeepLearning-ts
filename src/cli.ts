/**
 * 命令行入口：对应原 Python 版 study_agent/cli.py。
 * 用法：node src/cli.ts [--workspace DIR] <ingest|audit|search|stats|review|benchmark|web>
 */
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

import { runTokenBenchmark } from "./benchmark/runner.ts";
import { configFromEnv, type AppConfig } from "./config.ts";
import { ReviewEngine } from "./engine/reviewer.ts";
import { auditKnowledgeBase } from "./kb/organizer.ts";
import { StudyStore } from "./kb/store.ts";
import { isDomain, isReviewMode, totalInputTokens, type Domain, type ReviewMode } from "./models.ts";
import { FSRSScheduler, selectReviewQueue } from "./scheduler/fsrs.ts";

function cmdIngest(config: AppConfig): number {
  const store = new StudyStore(config.dbPath);
  let summary;
  try {
    summary = store.ingestDirectory(config.notesDir, config.tier1MaxTokens);
  } finally {
    store.close();
  }

  const compression =
    summary.totalRawTokens > 0
      ? Math.round((1.0 - summary.totalDistilledTokens / summary.totalRawTokens) * 1000) / 10
      : 0.0;
  console.log(
    `[Ingest] 扫描文件: ${summary.scannedFiles} | 未变更跳过: ${summary.skippedUnchangedFiles} | 更新: ${summary.updatedFiles} | 删除: ${summary.deletedFiles}`,
  );
  console.log(
    `[Cards]  新增: ${summary.cardsAdded} | 更新: ${summary.cardsUpdated} | 保留进度: ${summary.cardsPreserved} | 总卡片: ${summary.totalCards}`,
  );
  console.log(
    `[Tokens] 原文总计: ${summary.totalRawTokens} tok -> 蒸馏卡片总计: ${summary.totalDistilledTokens} tok (本地压缩率: ${compression}%)`,
  );
  return 0;
}

function cmdAudit(config: AppConfig): number {
  const report = auditKnowledgeBase(config.notesDir);
  console.log(`[Audit] 文件总数: ${report.totalFiles} | 切片/卡片总数: ${report.totalSections}`);
  console.log(`[Domains] 分布: ${JSON.stringify(report.domainDistribution)}`);
  if (report.issues.length === 0) {
    console.log("知识库结构健康，未发现整理问题。");
    return 0;
  }
  console.log(`\n发现 ${report.issues.length} 条整理建议:`);
  for (const issue of report.issues) {
    console.log(`  [${issue.severity.toUpperCase()}] ${issue.path}: ${issue.message}`);
    console.log(`         -> ${issue.suggestion}`);
  }
  return 0;
}

function cmdSearch(config: AppConfig, query: string, limit: number): number {
  const store = new StudyStore(config.dbPath);
  let cards;
  try {
    cards = store.searchCards(query, limit);
  } finally {
    store.close();
  }

  if (cards.length === 0) {
    console.log(`未找到匹配 '${query}' 的知识卡片。`);
    return 0;
  }
  cards.forEach((c, idx) => {
    console.log(
      `${idx + 1}. [${c.domain}][L${c.level}] ${c.breadcrumb} (${c.distilledTokens}/${c.rawTokens} tok)`,
    );
    console.log(`   文件: ${c.docPath} | 标签: ${c.tags.join(", ")}`);
  });
  return 0;
}

function cmdStats(config: AppConfig): number {
  const store = new StudyStore(config.dbPath);
  let st: Record<string, any>;
  try {
    st = store.getStats();
  } finally {
    store.close();
  }

  console.log("=== 学习与 Token 统计 ===");
  console.log(
    `总卡片: ${st.total_cards} | 待复习: ${st.due_cards} | 累计复习次数: ${st.total_reviews} | 未解决盲区: ${st.unresolved_weaknesses}`,
  );
  console.log("\n按知识域分布:");
  for (const d of st.domains) {
    console.log(
      `  - ${String(d.domain).padEnd(10)} | 卡片: ${String(d.cards).padStart(2)} | 平均等级: L${Number(d.avg_level).toFixed(1)} ` +
        `| 蒸馏/原文: ${d.distilled_tokens}/${d.raw_tokens} tok`,
    );
  }

  const tok = st.tokens;
  if (tok.calls > 0) {
    const savings = Math.round((1.0 - tok.input_tokens / Math.max(1, tok.baseline_tokens)) * 1000) / 10;
    console.log("\nToken 消耗账本:");
    console.log(
      `  调用次数: ${tok.calls} | Input: ${tok.input_tokens} (Cached: ${tok.cached_tokens}) ` +
        `| Output: ${tok.output_tokens} | 估算成本: $${Number(tok.estimated_cost_usd).toFixed(6)}`,
    );
    console.log(`  对比单文件全量基准 (${tok.baseline_tokens} tok): 节省 ${savings}%`);
  } else {
    console.log("\nToken 消耗账本: 暂无调用记录（运行 review 开始学习）。");
  }
  return 0;
}

async function askQuestion(rl: readline.Interface, prompt: string): Promise<string | null> {
  return new Promise((resolve) => {
    rl.question(prompt, (answer) => resolve(answer));
    rl.once("close", () => resolve(null));
  });
}

async function cmdReview(
  config: AppConfig,
  domainStr: string | null,
  modeStr: string | null,
  count: number,
  overrideLevel: number | null,
  offline: boolean,
): Promise<number> {
  const store = new StudyStore(config.dbPath);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const domain: Domain | null = domainStr ? (domainStr as Domain) : null;
    const mode: ReviewMode | null = modeStr ? (modeStr as ReviewMode) : null;
    const cards = store.listCards(domain);
    if (cards.length === 0) {
      console.log("知识库暂无卡片，请先运行 `node src/cli.ts ingest`。");
      return 1;
    }

    const scheduler = new FSRSScheduler(undefined, config.desiredRetention);
    const queue = selectReviewQueue(cards, scheduler, count, true);
    const engine = new ReviewEngine(store, config, null, offline);

    const backendLabel = offline || !config.llmApiKey ? "OfflineMock (0 API Key)" : config.llmBaseUrl;
    console.log(`=== 开始复习 (共 ${queue.length} 题 | 后端: ${backendLabel}) ===\n`);

    for (let idx = 0; idx < queue.length; idx++) {
      const card = queue[idx]!;
      const turn = await engine.generateQuestion(card, { mode, overrideLevel });
      const q = turn.question;
      const pkt = turn.packet;
      console.log(
        `--- 第 ${idx + 1}/${queue.length} 题 | 域: ${card.domain} | 模式: ${turn.mode} | 难度: L${turn.level} ---`,
      );
      console.log(`知识点: ${card.breadcrumb}`);
      console.log(
        `[Context] Tier ${pkt.tierUsed} | Input: ${totalInputTokens(pkt)} tok (静态前缀 ${pkt.prefixTokens} + 动态 ${pkt.suffixTokens}) vs 整篇原文 ${pkt.baselineFullDocTokens} tok`,
      );
      if (q.isExtension) {
        console.log("[拓展延伸题 - 超出笔记原文]");
      }
      console.log(`\n问: ${q.question}`);
      console.log(`提示: ${q.hint}\n`);

      const userAnsRaw = await askQuestion(rl, "你的回答 (输入 q 退出本轮): ");
      if (userAnsRaw === null) {
        console.log("\n检测到输入结束，退出复习。");
        break;
      }
      const userAns = userAnsRaw.trim();
      if (["q", "quit", "exit"].includes(userAns.toLowerCase())) {
        console.log("已退出复习。");
        break;
      }

      const evalTurn = await engine.evaluateAnswer(turn, userAns);
      const ev = evalTurn.evaluation;
      console.log(
        `\n[评分] ${ev.rating}/4 | 难度变化: L${turn.level} -> L${evalTurn.newLevel} | 下次复习: ${evalTurn.nextDueDays} 天后`,
      );
      console.log(`[点评] ${ev.verdict}`);
      if (ev.gap) {
        console.log(`[记录盲区] ${ev.gap}`);
      }
      if (ev.followup) {
        console.log(`[进阶思考] ${ev.followup}`);
      }
      console.log(
        `[本轮Token] 出题(${turn.llmResult.inputTokens}in/${turn.llmResult.outputTokens}out, cache=${turn.llmResult.cachedTokens}) + ` +
          `判题(${evalTurn.llmResult.inputTokens}in/${evalTurn.llmResult.outputTokens}out, cache=${evalTurn.llmResult.cachedTokens})\n`,
      );
    }
  } finally {
    rl.close();
    store.close();
  }
  return 0;
}

function cmdBenchmark(config: AppConfig, numQuestions: number): number {
  const store = new StudyStore(config.dbPath);
  let report;
  try {
    if (store.listCards().length === 0) {
      store.ingestDirectory(config.notesDir, config.tier1MaxTokens);
    }
    report = runTokenBenchmark(store, numQuestions, config.tier1MaxTokens, config.tier2MaxTokens);
  } finally {
    store.close();
  }

  console.log(
    `=== Token 效率对比实验 (${report.numQuestions} 题 / ${report.numQuestions * 2} 次 LLM 调用) ===`,
  );
  console.log(
    `知识库规模: ${report.kbTotalCards} 张卡片 | 原文总计: ${report.kbTotalRawTokens} tok ` +
      `| 蒸馏总计: ${report.kbTotalDistilledTokens} tok\n`,
  );
  const header =
    `${"策略".padEnd(50)} | ${"Input Tok".padStart(9)} | ${"Cached".padStart(7)} | ` +
    `${"有效Input".padStart(9)} | ${"Output".padStart(6)} | ${"节省(有效)".padStart(9)} | ${"估算成本".padStart(9)}`;
  console.log(header);
  console.log("-".repeat(header.length));
  for (const s of report.strategies) {
    console.log(
      `${s.name.padEnd(50)} | ${String(s.totalInputTokens).padStart(9)} | ${String(s.cachedInputTokens).padStart(7)} | ` +
        `${String(s.effectiveBillableInputTokens).padStart(9)} | ${String(s.totalOutputTokens).padStart(6)} | ` +
        `${(s.effectiveSavingsVsFullKbPct.toFixed(1) + "%").padStart(9)} | ${("$" + s.estimatedCostUsd.toFixed(5)).padStart(9)}`,
    );
  }
  return 0;
}

interface CliArgs {
  workspace: string | null;
  command: string;
  positional: string[];
  options: Map<string, string | boolean>;
}

function printUsage(): void {
  console.log(
    [
      "用法: node src/cli.ts [--workspace DIR] <command> [options]",
      "",
      "命令:",
      "  ingest                        增量扫描并索引 notes/ 目录，生成本地知识卡片",
      "  audit                         知识库体检与目录/结构整理建议",
      "  search <query> [--limit N]    零 Token 本地 BM25/全文检索知识卡片",
      "  stats                         查看学习进度、知识域掌握情况与 Token 消耗账本",
      "  review [options]              启动交互式复习考核",
      "    --domain <d>  --mode <m>  --count <n>  --level <1-4>  --offline",
      "  benchmark [--questions N]     运行 Token 效率对比实验",
      "  web [--host H] [--port P] [--offline]",
      "                                启动本地 Web 前端与交互式复习工作台",
    ].join("\n"),
  );
}

export function parseCliArgs(argv: string[]): CliArgs | null {
  const options = new Map<string, string | boolean>();
  const positional: string[] = [];
  let workspace: string | null = null;

  let i = 0;
  while (i < argv.length) {
    const arg = argv[i]!;
    if (arg === "--workspace") {
      const val = argv[i + 1];
      if (val === undefined) {
        console.error("错误: --workspace 需要一个参数");
        return null;
      }
      workspace = val;
      i += 2;
      continue;
    }
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      const valueFlags = new Set(["domain", "mode", "count", "level", "limit", "questions", "host", "port"]);
      const boolFlags = new Set(["offline"]);
      if (valueFlags.has(key)) {
        if (next === undefined || next.startsWith("--")) {
          console.error(`错误: --${key} 需要一个参数`);
          return null;
        }
        options.set(key, next);
        i += 2;
      } else if (boolFlags.has(key)) {
        options.set(key, true);
        i += 1;
      } else {
        console.error(`错误: 未知选项 --${key}`);
        return null;
      }
      continue;
    }
    positional.push(arg);
    i += 1;
  }

  const command = positional.shift() ?? "";
  return { workspace, command, positional, options };
}

function intOption(args: CliArgs, key: string, fallback: number): number {
  const raw = args.options.get(key);
  if (raw === undefined) {
    return fallback;
  }
  const n = parseInt(String(raw), 10);
  if (Number.isNaN(n)) {
    throw new Error(`错误: --${key} 必须是整数`);
  }
  return n;
}

export async function main(argv: string[]): Promise<number> {
  const args = parseCliArgs(argv);
  if (!args) {
    printUsage();
    return 2;
  }
  const config = configFromEnv(args.workspace ?? undefined);

  switch (args.command) {
    case "ingest":
      return cmdIngest(config);
    case "audit":
      return cmdAudit(config);
    case "search": {
      const query = args.positional[0];
      if (query === undefined) {
        console.error("错误: search 需要一个检索关键词");
        return 2;
      }
      return cmdSearch(config, query, intOption(args, "limit", 5));
    }
    case "stats":
      return cmdStats(config);
    case "review": {
      const domain = (args.options.get("domain") as string | undefined) ?? null;
      const mode = (args.options.get("mode") as string | undefined) ?? null;
      if (domain !== null && !isDomain(domain)) {
        console.error(`错误: --domain 必须是 ${["theory", "syntax", "new_tech", "project", "algorithm", "english"].join("/")}`);
        return 2;
      }
      if (mode !== null && !isReviewMode(mode)) {
        console.error(`错误: --mode 必须是 ${["bagu", "project", "syntax", "algo", "open", "english"].join("/")}`);
        return 2;
      }
      const levelRaw = args.options.get("level") as string | undefined;
      let level: number | null = null;
      if (levelRaw !== undefined) {
        level = parseInt(levelRaw, 10);
        if (![1, 2, 3, 4].includes(level)) {
          console.error("错误: --level 必须是 1/2/3/4");
          return 2;
        }
      }
      return cmdReview(
        config,
        domain,
        mode,
        intOption(args, "count", 3),
        level,
        args.options.get("offline") === true,
      );
    }
    case "benchmark":
      return cmdBenchmark(config, intOption(args, "questions", 10));
    case "web": {
      const { runWebServer } = await import("./web/server.ts");
      runWebServer(config, {
        host: (args.options.get("host") as string | undefined) ?? "127.0.0.1",
        port: intOption(args, "port", 8765),
        offline: args.options.get("offline") === true,
      });
      return 0;
    }
    default:
      printUsage();
      return args.command === "" ? 2 : 1;
  }
}

// 直接执行时启动 CLI
const isEntry =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntry) {
  main(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      console.error(String(err));
      process.exitCode = 1;
    });
}
