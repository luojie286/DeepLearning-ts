import { RhineArchiveScene, type SceneColumn } from "./rhine_scene.js";

/**
 * CS Smart Review Agent Web 前端主逻辑。
 * TypeScript 移植自原 Python 项目的 web/static/app.js（行为保持一致）。
 */

const DOMAIN_ORDER = [
  { domain: "theory", label: "理论 / 八股" },
  { domain: "project", label: "项目实战" },
  { domain: "syntax", label: "语法细节" },
  { domain: "algorithm", label: "算法思维" },
  { domain: "new_tech", label: "新技术" },
  { domain: "english", label: "计算机英语" },
];

const DOMAIN_LABELS: Record<string, string> = {
  theory: "理论 / 八股",
  syntax: "语法细节",
  new_tech: "新技术",
  project: "项目实战",
  algorithm: "算法思维",
  english: "计算机英语",
};

const RATING_LABELS: Record<number, string> = {
  1: "1 / 4 AGAIN · 遗忘",
  2: "2 / 4 HARD · 模糊",
  3: "3 / 4 GOOD · 掌握",
  4: "4 / 4 EASY · 透彻",
};

const VIEW_META: Record<string, [string, string, string]> = {
  dashboard: [
    "RL-01 // COGNITION OVERVIEW",
    "总览控制台",
    "面向计算机科学专业的渐进式考核与极致低 Token 上下文工程",
  ],
  review: [
    "RL-02 // ACTIVE RECALL CHAMBER",
    "沉浸考核终端",
    "FSRS-4.5 智能挑题 · 6 种 CS 考核协议 · 实时上下文 Token 透视",
  ],
  kb: [
    "RL-03 // ARCHIVE REPOSITORY",
    "知识档案库",
    "零 Token 本地 FTS5 检索 · Tier 1 蒸馏卡片与原始切片双栏对照",
  ],
  benchmark: [
    "RL-04 // TOKEN EFFICIENCY LAB",
    "Token 效率实验台",
    "在当前真实知识库上量化对比 4 种上下文工程策略的 Token 与成本",
  ],
  settings: [
    "RL-05 // TERMINAL PARAMETERS",
    "终端参数配置",
    "轻量/强力模型分层路由、Token 预算与 FSRS 留存率参数",
  ],
};

// ---- API 响应类型（与 src/web/server.ts 的 JSON 契约一致） ----

interface DomainStat {
  domain: string;
  cards: number;
  avg_level: number;
  distilled_tokens: number;
  raw_tokens: number;
}

interface TokensInfo {
  calls: number;
  input_tokens: number;
  cached_tokens: number;
  output_tokens: number;
  baseline_tokens: number;
  estimated_cost_usd: number;
}

interface StatsConfig {
  notes_dir: string;
  backend: string;
  cheap_model: string;
  strong_model: string;
  tier1_max_tokens: number;
  tier2_max_tokens: number;
  desired_retention: number;
}

interface StatsResponse {
  total_cards: number;
  due_cards: number;
  unresolved_weaknesses: number;
  total_reviews: number;
  domains: DomainStat[];
  tokens: TokensInfo;
  config: StatsConfig;
}

interface CardItem {
  card_id: string;
  doc_path: string;
  breadcrumb: string;
  domain: string;
  tags: string[];
  priority: string;
  level: number;
  distilled_tokens: number;
  raw_tokens: number;
  distilled_text: string;
  raw_text: string;
  reps: number;
  lapses: number;
  stability: number;
  difficulty: number;
  due_at: string | null;
  weaknesses: string[];
  /** 客户端在 loadCards 中生成（3D 档案编号） */
  fileCode: string;
}

interface CardsResponse {
  cards: CardItem[];
  total: number;
}

interface Telemetry {
  tier_used: number;
  prefix_tokens: number;
  suffix_tokens: number;
  input_tokens: number;
  cached_tokens: number;
  output_tokens: number;
  baseline_doc_tokens: number;
  savings_vs_doc_pct: number;
  model_name: string;
  model_tier: string;
}

interface ReviewNextResponse {
  turn_id: string;
  card: {
    card_id: string;
    breadcrumb: string;
    doc_path: string;
    domain: string;
    tags: string[];
    level: number;
    weaknesses: string[];
  };
  mode: string;
  question: { q: string; hint: string; focus: string; is_extension: boolean };
  telemetry: Telemetry;
  context_preview: { static_prefix: string; dynamic_suffix: string };
}

interface ReviewSubmitResponse {
  rating: number;
  verdict: string;
  gap: string;
  followup: string;
  old_level: number;
  new_level: number;
  next_due_days: number;
  telemetry: { input_tokens: number; cached_tokens: number; output_tokens: number; model_name: string };
}

interface StrategyRow {
  name: string;
  total_input_tokens: number;
  cached_input_tokens: number;
  effective_billable_input_tokens: number;
  total_output_tokens: number;
  estimated_cost_usd: number;
  input_savings_vs_full_kb_pct: number;
  effective_savings_vs_full_kb_pct: number;
}

interface BenchmarkResponse {
  num_questions: number;
  kb_total_cards: number;
  kb_total_raw_tokens: number;
  kb_total_distilled_tokens: number;
  strategies: StrategyRow[];
}

interface IngestResponse {
  scanned_files: number;
  updated_files: number;
  total_cards: number;
}

interface AuditIssue {
  severity: string;
  path: string;
  message: string;
  suggestion: string;
}

interface AuditResponse {
  total_files: number;
  total_sections: number;
  issues: AuditIssue[];
}

// ---- 前端状态 ----

interface KbColumn extends SceneColumn {
  cards: CardItem[];
}

interface AppState {
  currentView: string;
  activeTurnId: string | null;
  seenCardIds: string[];
  inspectedCardId: string | null;
  stats: StatsResponse | null;
  kbColumns: KbColumn[];
  kbActiveCol: number;
  kbActiveRow: number;
  kbMode: "3d" | "list";
  kbScene: RhineArchiveScene | null;
  extractTimer: ReturnType<typeof setTimeout> | null;
  extractingCard: CardItem | null;
}

const state: AppState = {
  currentView: "dashboard",
  activeTurnId: null,
  seenCardIds: [],
  inspectedCardId: null,
  stats: null,
  kbColumns: [],
  kbActiveCol: 0,
  kbActiveRow: 0,
  kbMode: "3d", // "3d" | "list"
  kbScene: null,
  extractTimer: null,
  extractingCard: null,
};

function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;

function showToast(msg: string): void {
  const el = $<HTMLDivElement>("toast");
  el.textContent = `[SYS] ${msg}`;
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 3200);
}

function applyTheme(theme: string): void {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem("rl_theme", theme);
  $("theme-indicator").textContent = theme === "night" ? "☾ ORBIT NIGHT" : "☀ DAYLIGHT";
  if (state.kbScene) state.kbScene.setTheme(theme);
}

function initTheme(): void {
  const saved = localStorage.getItem("rl_theme") || "day";
  applyTheme(saved);
}

async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

function switchView(view: string): void {
  state.currentView = view;
  document.querySelectorAll<HTMLElement>(".nav-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === view);
  });
  document.querySelectorAll<HTMLElement>(".view").forEach((sec) => {
    sec.classList.toggle("active", sec.id === `view-${view}`);
  });
  const [code, title, sub] = VIEW_META[view] || ["", "", ""];
  $("page-code").textContent = code;
  $("page-title").textContent = title;
  $("page-subtitle").textContent = sub;

  if (view !== "kb") cancelCardExtraction();

  const mainEl = document.querySelector<HTMLElement>(".main")!;
  const isKb3D = view === "kb" && state.kbMode === "3d";
  mainEl.classList.toggle("kb-fullbleed", isKb3D);
  if (state.kbScene) {
    state.kbScene.setActive(isKb3D);
  }

  if (view === "dashboard" || view === "settings") loadStats();
  if (view === "kb") loadCards();
  if (view === "benchmark") runBenchmark();
}

async function loadStats(): Promise<void> {
  try {
    const data = await api<StatsResponse>("/api/stats");
    state.stats = data;
    renderDashboard(data);
    renderSettings(data.config);
  } catch (err) {
    showToast(`加载统计失败: ${(err as Error).message}`);
  }
}

function renderSegmentedGauge(avgLevel: number): string {
  let html = '<div class="gauge-segs">';
  for (let i = 1; i <= 4; i++) {
    let cls = "";
    if (avgLevel >= i) cls = "filled";
    else if (avgLevel >= i - 0.5) cls = "partial";
    html += `<div class="gauge-seg ${cls}"></div>`;
  }
  html += "</div>";
  return html;
}

function renderDashboard(data: StatsResponse): void {
  $("kpi-total-cards").textContent = String(data.total_cards).padStart(2, "0");
  $("kpi-due-cards").textContent = String(data.due_cards).padStart(2, "0");
  $("kpi-weaknesses").textContent = String(data.unresolved_weaknesses).padStart(2, "0");
  $("kpi-reviews").textContent = `TOTAL REVIEWS: ${data.total_reviews}`;

  const totalRaw = data.domains.reduce((a, d) => a + d.raw_tokens, 0);
  const totalDist = data.domains.reduce((a, d) => a + d.distilled_tokens, 0);
  const compPct = totalRaw > 0 ? ((1 - totalDist / totalRaw) * 100).toFixed(1) : "0.0";
  $("kpi-compression").textContent = `DISTILL -${compPct}% (${totalDist}/${totalRaw} TOK)`;

  const tok = data.tokens;
  if (tok.calls > 0 && tok.baseline_tokens > 0) {
    const sav = ((1 - tok.input_tokens / tok.baseline_tokens) * 100).toFixed(1);
    $("kpi-token-savings").textContent = `${sav}%`;
    $("kpi-token-detail").textContent = `IN ${tok.input_tokens} / CACHE ${tok.cached_tokens}`;
  } else {
    $("kpi-token-savings").textContent = "--";
    $("kpi-token-detail").textContent = "AWAITING FIRST SESSION";
  }

  $("backend-text").textContent =
    data.config.backend === "offline-mock" ? "OFFLINE-MOCK" : "API UPLINK";

  const grid = $("domain-grid");
  grid.innerHTML = "";
  data.domains.forEach((d, idx) => {
    const code = String(idx + 1).padStart(2, "0");
    const card = document.createElement("div");
    card.className = "domain-card";
    card.innerHTML = `
      <div class="domain-top">
        <div>
          <span class="domain-idx mono">S-${code}</span>
          <span class="domain-name">${DOMAIN_LABELS[d.domain] || d.domain}</span>
        </div>
        <span class="domain-lvl">L${d.avg_level.toFixed(1)} / 4.0</span>
      </div>
      ${renderSegmentedGauge(d.avg_level)}
      <div class="domain-meta">
        <span>${d.cards} ARCHIVES</span>
        <span>${d.distilled_tokens}/${d.raw_tokens} TOK</span>
      </div>
    `;
    card.addEventListener("click", () => {
      $<HTMLSelectElement>("rev-domain").value = d.domain;
      $<HTMLSelectElement>("rev-mode").value = "";
      switchView("review");
      fetchNextQuestion();
    });
    grid.appendChild(card);
  });
}

function renderSettings(cfg: StatsConfig): void {
  const rows: Array<[string, string]> = [
    ["NOTES_DIR // 笔记目录", cfg.notes_dir],
    ["BACKEND // 推理后端", cfg.backend],
    ["CHEAP_TIER // 轻量模型 (L1/L2/初判)", cfg.cheap_model],
    ["STRONG_TIER // 强力模型 (L3/L4/项目拷打)", cfg.strong_model],
    ["TIER1_BUDGET // 蒸馏卡片上限", `${cfg.tier1_max_tokens} tokens`],
    ["TIER2_BUDGET // 原文片段上限", `${cfg.tier2_max_tokens} tokens`],
    ["FSRS_RETENTION // 目标记忆留存率", `${Math.round(cfg.desired_retention * 100)}%`],
  ];
  $("settings-grid").innerHTML = rows
    .map(
      ([k, v]) => `
      <div class="setting-item">
        <div class="setting-k">${k}</div>
        <div class="setting-v">${v}</div>
      </div>`
    )
    .join("");
}

async function runIngest(): Promise<void> {
  try {
    const res = await api<IngestResponse>("/api/ingest", { method: "POST", body: "{}" });
    showToast(`SYNC OK: 扫描 ${res.scanned_files} 文件, 更新 ${res.updated_files}, 共 ${res.total_cards} 卡片`);
    await loadStats();
    if (state.currentView === "kb") loadCards();
  } catch (err) {
    showToast(`同步失败: ${(err as Error).message}`);
  }
}

async function runAudit(): Promise<void> {
  try {
    const res = await api<AuditResponse>("/api/audit");
    switchView("dashboard");
    const panel = $<HTMLDivElement>("dashboard-audit-panel");
    const body = $<HTMLDivElement>("dashboard-audit-body");
    panel.style.display = "block";
    if (!res.issues.length) {
      body.innerHTML = `<p class="mono" style="color:var(--success);font-weight:700;">[OK] 知识库结构健康（${res.total_files} 文件 / ${res.total_sections} 卡片），未发现异常。</p>`;
    } else {
      body.innerHTML = res.issues
        .map(
          (i) => `
          <div class="callout" style="margin-top:8px;">
            <strong class="mono">[${i.severity.toUpperCase()}] ${i.path}</strong>：${i.message}<br/>
            <span class="muted">建议：${i.suggestion}</span>
          </div>`
        )
        .join("");
    }
  } catch (err) {
    showToast(`体检失败: ${(err as Error).message}`);
  }
}

async function fetchNextQuestion(explicitCardId: string | null = null): Promise<void> {
  const payload = {
    domain: $<HTMLSelectElement>("rev-domain").value || null,
    mode: $<HTMLSelectElement>("rev-mode").value || null,
    level: $<HTMLSelectElement>("rev-level").value ? Number($<HTMLSelectElement>("rev-level").value) : null,
    card_id: explicitCardId,
    exclude_ids: explicitCardId ? [] : state.seenCardIds.slice(-6),
  };

  $<HTMLButtonElement>("btn-next-question").disabled = true;
  try {
    const data = await api<ReviewNextResponse>("/api/review/next", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    state.activeTurnId = data.turn_id;
    state.seenCardIds.push(data.card.card_id);
    renderQuestion(data);
  } catch (err) {
    showToast(`出题失败: ${(err as Error).message}`);
  } finally {
    $<HTMLButtonElement>("btn-next-question").disabled = false;
  }
}

function renderQuestion(data: ReviewNextResponse): void {
  $("review-empty").classList.add("hidden");
  $("review-active").classList.remove("hidden");
  $("eval-panel").classList.add("hidden");
  $("answer-panel").classList.remove("hidden");
  $<HTMLTextAreaElement>("answer-input").value = "";
  $<HTMLTextAreaElement>("answer-input").focus();

  $("q-domain-badge").textContent = data.card.domain.toUpperCase();
  $("q-mode-badge").textContent = data.mode.toUpperCase();
  $("q-level-badge").textContent = `L${data.card.level}`;
  $("q-ext-badge").classList.toggle("hidden", !data.question.is_extension);

  const t = data.telemetry;
  $("q-telemetry-text").textContent =
    `TIER-${t.tier_used} · IN ${t.input_tokens} TOK (PREFIX ${t.prefix_tokens} / CACHE ${t.cached_tokens}) VS DOC ${t.baseline_doc_tokens} TOK · -${t.savings_vs_doc_pct}%`;

  $("q-breadcrumb").textContent = `ARCHIVE // ${data.card.breadcrumb}  [${data.card.doc_path}]`;
  $("q-text").textContent = data.question.q;

  const wBox = $("q-weakness-box");
  if (data.card.weaknesses && data.card.weaknesses.length) {
    wBox.textContent = `[GAP TARGET] 历史盲区强化：${data.card.weaknesses.join("；")}`;
    wBox.classList.remove("hidden");
  } else {
    wBox.classList.add("hidden");
  }

  $("q-hint-box").textContent = `思路提示：${data.question.hint}`;
  $("q-hint-box").classList.add("hidden");
  $("q-ctx-box").classList.add("hidden");
  $("ctx-prefix-pre").textContent = data.context_preview.static_prefix;
  $("ctx-suffix-pre").textContent = data.context_preview.dynamic_suffix;
}

async function submitAnswer(overrideText: string | null = null): Promise<void> {
  if (!state.activeTurnId) return;
  const answer = overrideText !== null ? overrideText : $<HTMLTextAreaElement>("answer-input").value.trim();
  $<HTMLButtonElement>("btn-submit-answer").disabled = true;
  try {
    const res = await api<ReviewSubmitResponse>("/api/review/submit", {
      method: "POST",
      body: JSON.stringify({ turn_id: state.activeTurnId, answer }),
    });
    state.activeTurnId = null;
    renderEvaluation(res);
    loadStats();
  } catch (err) {
    showToast(`判题失败: ${(err as Error).message}`);
  } finally {
    $<HTMLButtonElement>("btn-submit-answer").disabled = false;
  }
}

function renderEvaluation(res: ReviewSubmitResponse): void {
  $("eval-panel").classList.remove("hidden");
  const pill = $("eval-rating-pill");
  pill.className = `rating-pill mono rating-${res.rating}`;
  pill.textContent = RATING_LABELS[res.rating] || `${res.rating}/4`;

  $("eval-level-shift").textContent = `GRADE: L${res.old_level} → L${res.new_level}`;
  $("eval-due-days").textContent = `NEXT REVIEW: +${res.next_due_days}D`;
  $("eval-tokens-meta").textContent =
    `EVAL ${res.telemetry.input_tokens}IN (CACHE ${res.telemetry.cached_tokens}) / ${res.telemetry.output_tokens}OUT`;

  $("eval-verdict").textContent = res.verdict;
  const gapEl = $("eval-gap");
  if (res.gap) {
    gapEl.textContent = `[LOGGED GAP] ${res.gap}`;
    gapEl.classList.remove("hidden");
  } else {
    gapEl.classList.add("hidden");
  }
  $("eval-followup").textContent = res.followup ? `进阶思考：${res.followup}` : "";
}

function getActiveKbCard(): CardItem | null {
  const col = state.kbColumns[state.kbActiveCol];
  if (!col || !col.cards.length) return null;
  return col.cards[state.kbActiveRow] || null;
}

function setKbMode(mode: "3d" | "list"): void {
  state.kbMode = mode;
  const is3d = mode === "3d";
  $("kb-rhine-stage").classList.toggle("hidden", !is3d);
  $("kb-list-wrap").classList.toggle("hidden", is3d);
  document.querySelector<HTMLElement>(".main")!.classList.toggle("kb-fullbleed", state.currentView === "kb" && is3d);
  if (state.kbScene) {
    state.kbScene.setActive(state.currentView === "kb" && is3d);
  }
}

function selectKbPosition(colIdx: number, rowIdx: number): void {
  if (!state.kbColumns.length) return;
  state.kbActiveCol = (colIdx + state.kbColumns.length) % state.kbColumns.length;
  const col = state.kbColumns[state.kbActiveCol]!;
  state.kbActiveRow = col.cards.length ? (rowIdx + col.cards.length) % col.cards.length : 0;
  if (state.kbScene) {
    state.kbScene.select(state.kbActiveCol, state.kbActiveRow, false);
  }
  renderKbHud();
}

function renderKbHud(): void {
  const col = state.kbColumns[state.kbActiveCol];
  const card = getActiveKbCard();
  if (!col || !card) return;

  $("kb-domain-zh").textContent = col.label;
  $("kb-file-number").textContent = `FILE NUMBER: X-${card.fileCode}`;
  $("kb-card-title").textContent = card.breadcrumb;
  const gapStr = card.weaknesses.length ? ` · GAP ${card.weaknesses.length}` : "";
  $("kb-card-meta").textContent =
    `L${card.level} · DISTILL ${card.distilled_tokens}/${card.raw_tokens} TOK · REPS ${card.reps}${gapStr}`;

  $("kb-row-curr").textContent = String(state.kbActiveRow + 1).padStart(2, "0");
  $("kb-row-total").textContent = String(col.cards.length).padStart(2, "0");
  $("kb-col-index").textContent =
    `COLUMN ${String(state.kbActiveCol + 1).padStart(2, "0")} / ${String(state.kbColumns.length).padStart(2, "0")}`;
  $("kb-col-name").textContent = col.label;

  const strip = $("kb-tick-strip");
  strip.innerHTML = "";
  const total = col.cards.length;
  const maxTicks = 15;
  let startIdx = 0;
  let endIdx = total;
  if (total > maxTicks) {
    startIdx = Math.max(0, Math.min(state.kbActiveRow - Math.floor(maxTicks / 2), total - maxTicks));
    endIdx = startIdx + maxTicks;
  }
  for (let i = startIdx; i < endIdx; i++) {
    const tick = document.createElement("span");
    tick.className = `kb-tick-mark${i === state.kbActiveRow ? " active" : ""}`;
    tick.addEventListener("click", () => selectKbPosition(state.kbActiveCol, i));
    strip.appendChild(tick);
  }
}

async function runKbModalSearch(): Promise<void> {
  const q = $<HTMLInputElement>("kb-modal-search-input").value.trim();
  const data = await api<CardsResponse>(`/api/cards${q ? `?q=${encodeURIComponent(q)}` : ""}`);
  const box = $("kb-modal-search-results");
  if (!data.cards.length) {
    box.innerHTML = `<div class="muted">未找到匹配档案。</div>`;
    return;
  }
  box.innerHTML = "";
  for (const c of data.cards) {
    const row = document.createElement("div");
    row.className = "kb-card-row";
    row.innerHTML = `
      <div>
        <div class="kb-card-title">${c.breadcrumb}</div>
        <div class="kb-card-sub"><span>${c.doc_path}</span><span>${c.distilled_tokens}/${c.raw_tokens} TOK</span></div>
      </div>
      <span class="domain-chip">${c.domain} · L${c.level}</span>
    `;
    row.addEventListener("click", () => {
      $("kb-search-modal").classList.add("hidden");
      setKbMode("3d");
      for (let ci = 0; ci < state.kbColumns.length; ci++) {
        const ri = state.kbColumns[ci]!.cards.findIndex((x) => x.card_id === c.card_id);
        if (ri !== -1) {
          selectKbPosition(ci, ri);
          break;
        }
      }
    });
    box.appendChild(row);
  }
}

async function loadCards(): Promise<void> {
  const q = $<HTMLInputElement>("kb-search").value.trim();
  const domain = $<HTMLSelectElement>("kb-domain-filter").value;
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (domain) params.set("domain", domain);

  try {
    // Load full archive for 3D columns when not filtering list, plus filtered list
    const [allData, listData] = await Promise.all([
      api<CardsResponse>("/api/cards"),
      q || domain ? api<CardsResponse>(`/api/cards?${params.toString()}`) : Promise.resolve(null),
    ]);

    const byDomain = new Map<string, CardItem[]>();
    for (const d of DOMAIN_ORDER) byDomain.set(d.domain, []);
    let idxCounter = 1;
    for (const c of allData.cards) {
      c.fileCode = String(idxCounter++).padStart(3, "0");
      if (!byDomain.has(c.domain)) byDomain.set(c.domain, []);
      byDomain.get(c.domain)!.push(c);
    }
    state.kbColumns = DOMAIN_ORDER.map((d) => ({
      domain: d.domain,
      label: d.label,
      cards: byDomain.get(d.domain) || [],
    })).filter((col) => col.cards.length > 0);

    if (state.kbScene) {
      state.kbScene.setColumns(state.kbColumns);
      state.kbScene.select(state.kbActiveCol, state.kbActiveRow, true);
    }
    renderKbHud();

    const cards = (listData || allData).cards;
    const list = $("kb-cards-list");
    if (!cards.length) {
      list.innerHTML = `<div class="empty-state"><div class="empty-title">未找到匹配档案</div></div>`;
      return;
    }
    list.innerHTML = "";
    for (const c of cards) {
      const row = document.createElement("div");
      row.className = "kb-card-row";
      row.innerHTML = `
        <div>
          <div class="kb-card-title">${c.breadcrumb}</div>
          <div class="kb-card-sub">
            <span>${c.doc_path}</span>
            <span>DISTILL ${c.distilled_tokens}/${c.raw_tokens} TOK</span>
            <span>REPS ${c.reps} · S=${c.stability}</span>
            ${c.weaknesses.length ? `<span style="color:var(--danger)">GAP: ${c.weaknesses.length}</span>` : ""}
          </div>
        </div>
        <div class="kb-card-right">
          <span class="domain-chip">${c.domain}</span>
          <span class="spec-tag mono">L${c.level}</span>
        </div>
      `;
      row.addEventListener("click", () => openCardModal(c));
      list.appendChild(row);
    }
  } catch (err) {
    showToast(`加载知识库失败: ${(err as Error).message}`);
  }
}

function startCardExtractionFlow(card: CardItem | null): void {
  if (!card) return;
  // If not currently in 3D KB mode, open modal directly
  if (state.currentView !== "kb" || state.kbMode !== "3d" || !state.kbScene) {
    openCardModal(card);
    return;
  }

  clearTimeout(state.extractTimer ?? undefined);
  state.extractingCard = card;

  // Stage 2: Extract 3D cartridge upward & sweep camera into close-up showcase
  state.kbScene.setExtractMode(true);
  $("kb-hud").classList.add("extracting-fade");

  const code = card.fileCode || "001";
  $("extract-code").textContent = `EXTRACTING ARCHIVE // X-${code}`;
  $("extract-status").textContent = "OPTICAL SCAN · DECRYPTING TIER-1/2";
  $("extract-title").textContent = card.breadcrumb;
  $("extract-meta").textContent =
    `${card.domain.toUpperCase()} · CLEARANCE L${card.level} · DISTILL ${card.distilled_tokens}/${card.raw_tokens} TOK`;

  // Restart CSS animations cleanly
  const hud = $("kb-extract-hud");
  const scan = $("extract-scanline");
  const fill = $("extract-bar-fill");
  hud.classList.remove("hidden");
  scan.style.animation = "none";
  fill.style.animation = "none";
  void (scan as HTMLElement).offsetWidth;
  scan.style.animation = "";
  fill.style.animation = "";

  // Auto-transition to Screen 2 (Archive Inspector Modal) after 1.1s showcase
  state.extractTimer = setTimeout(() => {
    finishCardExtractionToModal();
  }, 1100);
}

function finishCardExtractionToModal(): void {
  clearTimeout(state.extractTimer ?? undefined);
  state.extractTimer = null;
  const card = state.extractingCard;
  $("kb-extract-hud").classList.add("hidden");
  if (card) {
    openCardModal(card);
  }
}

function cancelCardExtraction(): void {
  clearTimeout(state.extractTimer ?? undefined);
  state.extractTimer = null;
  state.extractingCard = null;
  $("kb-extract-hud").classList.add("hidden");
  $("kb-hud").classList.remove("extracting-fade");
  if (state.kbScene) state.kbScene.setExtractMode(false);
}

function openCardModal(card: CardItem): void {
  state.inspectedCardId = card.card_id;
  $("modal-breadcrumb").textContent = card.breadcrumb;
  $("modal-meta").textContent =
    `${card.domain.toUpperCase()} · L${card.level} · TIER-1 ${card.distilled_tokens} TOK VS TIER-2 ${card.raw_tokens} TOK`;
  $("modal-distilled").textContent = card.distilled_text;
  $("modal-raw").textContent = card.raw_text;
  $("card-modal").classList.remove("hidden");
}

function closeCardModal(): void {
  $("card-modal").classList.add("hidden");
  // Smoothly retract 3D cartridge back into its rack slot & restore Screen 1 HUD
  cancelCardExtraction();
}

async function runBenchmark(): Promise<void> {
  const n = $<HTMLInputElement>("bench-questions").value || "10";
  $<HTMLButtonElement>("btn-run-bench").disabled = true;
  try {
    const data = await api<BenchmarkResponse>(`/api/benchmark?questions=${n}`);
    $("bench-meta").textContent =
      `KB ${data.kb_total_cards} CARDS · RAW ${data.kb_total_raw_tokens} TOK → DISTILL ${data.kb_total_distilled_tokens} TOK`;

    const maxEff = Math.max(...data.strategies.map((s) => s.effective_billable_input_tokens), 1);
    $("bench-bars").innerHTML = data.strategies
      .map((s, idx) => {
        const w = Math.max(3, Math.round((s.effective_billable_input_tokens / maxEff) * 100));
        const isOurs = idx === data.strategies.length - 1;
        return `
          <div class="bench-row">
            <div class="bench-row-head">
              <strong>${s.name}</strong>
              <span class="mono">${s.effective_billable_input_tokens.toLocaleString()} TOK · -${s.effective_savings_vs_full_kb_pct.toFixed(1)}% · $${s.estimated_cost_usd.toFixed(5)}</span>
            </div>
            <div class="bench-bar-track">
              <div class="bench-bar-fill ${isOurs ? "ours" : ""}" style="width:${w}%"></div>
            </div>
          </div>`;
      })
      .join("");

    $("bench-tbody").innerHTML = data.strategies
      .map((s, idx) => {
        const isOurs = idx === data.strategies.length - 1;
        return `
          <tr class="${isOurs ? "row-ours" : ""}">
            <td>${s.name}</td>
            <td class="num">${s.total_input_tokens.toLocaleString()}</td>
            <td class="num">${s.cached_input_tokens.toLocaleString()}</td>
            <td class="num">${s.effective_billable_input_tokens.toLocaleString()}</td>
            <td class="num">${s.total_output_tokens.toLocaleString()}</td>
            <td class="num">${s.effective_savings_vs_full_kb_pct.toFixed(1)}%</td>
            <td class="num">$${s.estimated_cost_usd.toFixed(5)}</td>
          </tr>`;
      })
      .join("");
  } catch (err) {
    showToast(`实验运行失败: ${(err as Error).message}`);
  } finally {
    $<HTMLButtonElement>("btn-run-bench").disabled = false;
  }
}

// Wire events
document.querySelectorAll<HTMLElement>(".nav-item").forEach((btn) => {
  btn.addEventListener("click", () => switchView(btn.dataset.view!));
});
$("btn-theme-toggle").addEventListener("click", () => {
  const cur = document.documentElement.getAttribute("data-theme") || "day";
  applyTheme(cur === "day" ? "night" : "day");
});
$("btn-sidebar-ingest").addEventListener("click", runIngest);
$("btn-top-audit").addEventListener("click", runAudit);
$("btn-close-audit").addEventListener("click", () => {
  $("dashboard-audit-panel").style.display = "none";
});
$("btn-top-start-review").addEventListener("click", () => {
  switchView("review");
  fetchNextQuestion();
});
$("btn-empty-start").addEventListener("click", () => fetchNextQuestion());
$("btn-next-question").addEventListener("click", () => fetchNextQuestion());
$("btn-eval-next").addEventListener("click", () => fetchNextQuestion());
$("btn-toggle-hint").addEventListener("click", () => $("q-hint-box").classList.toggle("hidden"));
$("btn-toggle-ctx").addEventListener("click", () => $("q-ctx-box").classList.toggle("hidden"));
$("btn-submit-answer").addEventListener("click", () => submitAnswer());
$("btn-skip-answer").addEventListener("click", () => submitAnswer("不知道"));
$("answer-input").addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
    e.preventDefault();
    submitAnswer();
  }
});

let searchTimer: ReturnType<typeof setTimeout> | undefined;
$("kb-search").addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadCards, 180);
});
$("kb-domain-filter").addEventListener("change", loadCards);
$("btn-kb-toggle-list").addEventListener("click", () => setKbMode("list"));
$("btn-kb-back-3d").addEventListener("click", () => setKbMode("3d"));
$("btn-kb-row-prev").addEventListener("click", () => selectKbPosition(state.kbActiveCol, state.kbActiveRow - 1));
$("btn-kb-row-next").addEventListener("click", () => selectKbPosition(state.kbActiveCol, state.kbActiveRow + 1));
$("btn-kb-col-prev").addEventListener("click", () => selectKbPosition(state.kbActiveCol - 1, 0));
$("btn-kb-col-next").addEventListener("click", () => selectKbPosition(state.kbActiveCol + 1, 0));
$("btn-kb-sync-inline").addEventListener("click", runIngest);

$("btn-kb-access-file").addEventListener("click", () => {
  const c = getActiveKbCard();
  if (c) startCardExtractionFlow(c);
});
$("kb-extract-hud").addEventListener("click", () => {
  if (state.extractTimer) finishCardExtractionToModal();
});
$("btn-kb-quick-quiz").addEventListener("click", () => {
  const c = getActiveKbCard();
  if (!c) return;
  switchView("review");
  fetchNextQuestion(c.card_id);
});
$("btn-kb-open-search").addEventListener("click", () => {
  $("kb-search-modal").classList.remove("hidden");
  $<HTMLInputElement>("kb-modal-search-input").value = "";
  $<HTMLInputElement>("kb-modal-search-input").focus();
  runKbModalSearch();
});
$("btn-kb-search-close").addEventListener("click", () => $("kb-search-modal").classList.add("hidden"));
$("kb-search-backdrop").addEventListener("click", () => $("kb-search-modal").classList.add("hidden"));
let modalSearchTimer: ReturnType<typeof setTimeout> | undefined;
$("kb-modal-search-input").addEventListener("input", () => {
  clearTimeout(modalSearchTimer);
  modalSearchTimer = setTimeout(runKbModalSearch, 160);
});

// Wheel & keyboard controls active ONLY on 3D KB view
let kbWheelCooldown = 0;
$("kb-rhine-stage").addEventListener("wheel", (e) => {
  if (state.currentView !== "kb" || state.kbMode !== "3d") return;
  const now = Date.now();
  if (now - kbWheelCooldown < 180) return;
  kbWheelCooldown = now;
  if (e.deltaY > 0) selectKbPosition(state.kbActiveCol, state.kbActiveRow + 1);
  else if (e.deltaY < 0) selectKbPosition(state.kbActiveCol, state.kbActiveRow - 1);
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    $("kb-search-modal").classList.add("hidden");
    closeCardModal();
    return;
  }
  if (state.currentView !== "kb" || state.kbMode !== "3d") return;
  if (document.activeElement && ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
  if (e.key === "/") {
    e.preventDefault();
    $("kb-search-modal").classList.remove("hidden");
    $<HTMLInputElement>("kb-modal-search-input").focus();
    runKbModalSearch();
  } else if (e.key === "ArrowLeft") {
    e.preventDefault();
    selectKbPosition(state.kbActiveCol - 1, 0);
  } else if (e.key === "ArrowRight") {
    e.preventDefault();
    selectKbPosition(state.kbActiveCol + 1, 0);
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    selectKbPosition(state.kbActiveCol, state.kbActiveRow - 1);
  } else if (e.key === "ArrowDown") {
    e.preventDefault();
    selectKbPosition(state.kbActiveCol, state.kbActiveRow + 1);
  } else if (e.key === "Enter") {
    e.preventDefault();
    if (state.extractTimer) {
      finishCardExtractionToModal();
      return;
    }
    const c = getActiveKbCard();
    if (c) startCardExtractionFlow(c);
  }
});

$("btn-run-bench").addEventListener("click", runBenchmark);

$("btn-modal-close").addEventListener("click", closeCardModal);
$("modal-backdrop").addEventListener("click", closeCardModal);
$("btn-modal-quiz").addEventListener("click", () => {
  const cid = state.inspectedCardId;
  closeCardModal();
  switchView("review");
  fetchNextQuestion(cid);
});

// Boot Three.js KB Scene (paused until user opens 03 知识档案库)
state.kbScene = new RhineArchiveScene(
  $<HTMLCanvasElement>("rhine-canvas"),
  $("kb-rhine-stage"),
  {
    onSelectCard: (colIdx, rowIdx) => selectKbPosition(colIdx, rowIdx),
    onOpenActiveCard: () => {
      const c = getActiveKbCard();
      if (c) startCardExtractionFlow(c);
    },
  },
);

function updateKbClock(): void {
  const d = new Date();
  $("kb-clock").textContent =
    `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
}
updateKbClock();
setInterval(updateKbClock, 1000);

// Boot
initTheme();
loadStats();
