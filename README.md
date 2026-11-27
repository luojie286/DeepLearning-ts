# CS Smart Review Agent · TypeScript 版

面向计算机科学专业学习者的 **知识库驱动、由浅入深、极致 Token 效率** 复习考核 Agent。
本仓库是 [D:\Aprogram\DeepLearning](../DeepLearning)（Python 版）的 **TypeScript 全量复刻**，行为与数据格式与原版对齐。

将你的学习笔记放入 `notes/` 目录，系统自动完成增量切片、六大 CS 知识域归类、零 Token 知识卡片蒸馏与 FSRS-4.5 遗忘曲线调度，并以 **八股深挖 / 项目拷打 / 语法细节 / 算法思维 / 开放思考 / 计算机英语** 6 种专属模式对你进行 L1→L4 渐进式考核。

---

## 核心特性

- **覆盖 CS 六大知识域**：`theory`（理论/八股）、`syntax`（语法细节）、`new_tech`（新技术）、`project`（项目实战）、`algorithm`（算法与数据结构）、`english`（计算机英语）。
- **零依赖本地知识库引擎**：仅 Node.js 内置模块（`node:sqlite` + `FTS5` BM25 全文检索），支持 `.md` / `.ipynb` / 代码文件 / `.txt`，基于 SHA-256 增量索引并保留已有 FSRS 记忆进度。
- **极致 Token 效率（实测节省 93%–95% 有效 Input Token）**：
  - 3 层渐进加载（Tier 0 索引 → Tier 1 本地蒸馏卡 → Tier 2 按需限额原文）
  - 静态前缀对齐（Prompt Caching 友好）
  - 状态外部化（SQLite 持久记录 FSRS 状态与历史盲区，消灭 $O(N^2)$ 多轮对话膨胀）
  - 紧凑单行 JSON 输出 + 轻量/强力模型分层路由
- **科学记忆调度**：内置 **FSRS-4.5**（DSR 模型）+ 薄弱点加权 + 领域交错（Interleaving）+ L1→L4 自动升降级。
- **开箱即用**：内置离线模拟考官（`--offline`，0 API Key 可完整体验与测试），同时原生支持任意 OpenAI 兼容 API（OpenAI / DeepSeek / Gemini OpenAI-compat / Ollama）。

---

## 快速开始

需要 Node.js ≥ 23.6（直接运行 `.ts` 源文件，无需构建步骤）。`typescript` 仅用于类型检查。

```powershell
# 0. 安装开发依赖（仅类型检查需要）
npm install

# 1. 增量索引 notes/ 目录下的学习笔记
node --no-warnings src/cli.ts ingest

# 2. 知识库健康体检与整理建议
node --no-warnings src/cli.ts audit

# 3. 零 Token 本地检索知识卡片
node --no-warnings src/cli.ts search "JWT"

# 4. 运行离线交互式复习（体验全流程与 FSRS 调度）
node --no-warnings src/cli.ts review --count 3 --offline

# 指定复习模式（例如：项目拷打 / 八股深挖 / 语法细节）
node --no-warnings src/cli.ts review --domain project --mode project --level 3 --offline

# 5. 查看学习进度与 Token 消耗账本
node --no-warnings src/cli.ts stats

# 6. 运行 Token 效率对比实验
node --no-warnings src/cli.ts benchmark --questions 10

# 7. 启动本地 Web 复习工作台（http://127.0.0.1:8765，首次需先 npm run build:web）
node --no-warnings src/cli.ts web --offline
```

### 接入真实大模型（OpenAI 兼容接口）

```powershell
$env:LLM_API_KEY="your-api-key"
$env:LLM_BASE_URL="https://api.openai.com/v1"   # 或 DeepSeek / 本地 Ollama 等兼容地址
$env:LLM_CHEAP_MODEL="gpt-4o-mini"              # L1/L2 与常规判题
$env:LLM_STRONG_MODEL="gpt-4o"                  # L3/L4、项目拷打与开放思考
node --no-warnings src/cli.ts review --count 5
```

其他可选环境变量：`STUDY_NOTES_DIR`、`STUDY_DB_PATH`、`TOKEN_BUDGET_TIER1`、`TOKEN_BUDGET_TIER2`、`FSRS_RETENTION`。

---

## 与 Python 版的对应关系

| Python 版 | TypeScript 版 | 说明 |
|---|---|---|
| `study_agent/models.py`、`config.py` | `src/models.ts`、`src/config.ts` | 领域模型与环境配置 |
| `study_agent/kb/*` | `src/kb/*` | 解析/分类/蒸馏/体检/SQLite 存储（`node:sqlite` 替代 `sqlite3`） |
| `study_agent/scheduler/fsrs.py` | `src/scheduler/fsrs.ts` | FSRS-4.5 调度器 |
| `study_agent/context/*` | `src/context/*` | Token 估算器与 Tier1/2 上下文构建 |
| `study_agent/engine/*` | `src/engine/*` | Prompt 前缀、LLM Provider、复习引擎（异步 fetch） |
| `study_agent/benchmark/runner.py` | `src/benchmark/runner.ts` | 4 策略 Token 效率对比 |
| `study_agent/cli.py` | `src/cli.ts` | 命令行入口 |
| `study_agent/web/server.py` | `src/web/server.ts` | Web 服务（`node:http`） |
| `study_agent/web/static/app.js`、`rhine_scene.js` | `web/frontend/app.ts`、`rhine_scene.ts` | 前端第一方代码（TS 源码，`npm run build:web` 编译产出 `src/web/static/*.js`，产物不入库） |

> 关于「为什么产物里还有 JS」：浏览器无法直接执行 TypeScript，TS 源码必须编译成 JS 才能运行。
> 因此本项目保证 **所有第一方代码均为 TS 源码**，浏览器加载的 `.js` 是构建产物（已加入 `.gitignore`，
> 克隆后使用 Web 界面前需先执行 `npm run build:web`）；
> `vendor/three.module.min.js` 为第三方 Three.js 压缩产物，不属于第一方代码。

已验证的对齐点：知识库切片/蒸馏数值、4 策略基准实验输出、离线模拟考官 JSON 输出均与 Python 版逐位一致；测试套件 12 个用例与原版一一对应。

---

## 文档导航

- [01. 需求分析与任务规划](docs/01-requirements-and-tasks.md)
- [02. 系统架构、知识库整理与低 Token 核心设计](docs/02-architecture-and-token-efficiency.md)
- [03. Token 效率实测实验报告](docs/03-token-efficiency-experiments.md)

## 运行测试与类型检查

```powershell
npm test           # node --test，12 个用例
npm run typecheck  # tsc --noEmit（后端 + 前端两个 tsconfig）
npm run build:web  # 编译 web/frontend/*.ts -> src/web/static/*.js（使用 web 界面前需执行）
```
