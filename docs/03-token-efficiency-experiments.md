# 03. Token 效率实测实验报告

本实验基于仓库内真实 CS 示例知识库（`notes/` 下 6 个知识域、6 篇笔记、14 张切片卡片，原文总计 `4,133 tokens`，本地零 Token 蒸馏后 `2,102 tokens`，压缩率 **49.1%**），通过 `python -m study_agent benchmark` 可完全复现。

---

## 1. 对比策略定义

| 策略 | 上下文组织方式 | 对话状态 | Prompt Cache | 输出协议 | 模型选择 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **A. Naive Full-KB + Chat** | 每次全量塞入整个 `notes/` 原文 | 多轮对话历史累积 ($O(N^2)$) | 无 | 常规自然语言聊天 (~210 tok/call) | 统一强模型 |
| **B. Full Current File + Chat** | 仅塞入当前单篇完整笔记 | 多轮对话历史累积 ($O(N^2)$) | 无 | 常规自然语言聊天 (~210 tok/call) | 统一强模型 |
| **C. Naive RAG (Top-3, Stateless)** | 无状态单轮 + 召回 Top-3 原始切片 | 无状态 | 无 | 常规自然语言聊天 (~210 tok/call) | 统一强模型 |
| **D. Ours (本系统)** | **3层渐进加载 (Tier1 蒸馏卡 / Tier2 限额原文)** | **无状态 + SQLite 外部盲区摘要 ($O(1)$)** | **静态前缀对齐 (75%折扣)** | **紧凑单行 JSON (~90 tok/call)** | **L1/L2 轻量模型 + L3/L4/项目拷打 强模型** |

---

## 2. 实测数据对比

### 实验 1：10 题复习会话（20 次 LLM 调用：出题 + 判题）

| 策略 | 原始 Input Tok | Cached Tok | 有效计费 Input | Output Tok | 相对 A 节省(有效Input) | 估算总成本 |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| A. Naive Full-KB + Chat History | 131,010 | 0 | 131,010 | 4,200 | 0.0% | \$0.36952 |
| B. Full Current File + Chat History | 61,966 | 0 | 61,966 | 4,200 | 52.7% | \$0.19692 |
| C. Naive RAG (Top-3 Raw Chunks, Stateless) | 22,610 | 0 | 22,610 | 4,200 | 82.7% | \$0.09853 |
| **D. Ours (3-Tier + External State + Cache + Routing)** | **10,207** | **2,462** | **8,360** | **1,800** | **93.6%** | **\$0.01086** |

### 实验 2：20 题长会话（40 次 LLM 调用，验证多轮扩展性）

| 策略 | 原始 Input Tok | Cached Tok | 有效计费 Input | Output Tok | 相对 A 节省(有效Input) | 估算总成本 |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| A. Naive Full-KB + Chat History | 354,820 | 0 | 354,820 | 8,400 | 0.0% | \$0.97105 |
| B. Full Current File + Chat History | 217,420 | 0 | 217,420 | 8,400 | 38.7% | \$0.62755 |
| C. Naive RAG (Top-3 Raw Chunks, Stateless) | 44,756 | 0 | 44,756 | 8,400 | 87.4% | \$0.19589 |
| **D. Ours (3-Tier + External State + Cache + Routing)** | **21,818** | **6,817** | **16,705** | **3,600** | **95.3%** | **\$0.03550** |

---

## 3. 核心工程结论

1. **消灭 $O(N^2)$ 对话历史是第一大收益**：从 10 题扩展到 20 题时，策略 B（单文件+聊天历史）的有效 Input 从 61k 暴涨到 217k（增长 **3.5x**），而本系统将学习状态和错题盲区外部化到 SQLite，保持严格的 **$O(1)$ 单轮开销**。
2. **蒸馏卡片 + 渐进升级在质量与成本间取得最优平衡**：相比无状态 Naive RAG（策略 C），本系统仍进一步降低了 **62.7% 的有效 Input Token** 与 **81.9%–89.0% 的综合费用**，同时在 L3/L4、项目拷打、语法排坑时自动升至 Tier 2 原文片段，不丢失代码与压测指标细节。
3. **静态前缀对齐让长会话越用越省**：20 题会话中，总输入 Token 的 **31.2%** 命中静态前缀缓存（Prompt Cache）；若单次专注同一模式（如连续刷 15 道「项目拷打」或「八股深挖」），静态前缀命中率可进一步提升至 **90%+**。
4. **知识库规模越大，优势越悬殊**：当前示例库仅有 6 篇笔记（4.1k tokens）；当真实 CS 知识库增长至 100 篇笔记（~80k tokens）时，全量塞入模式单次复习即突破百万 Token，而本系统单题开销保持恒定。

---

## 4. 复现命令

```powershell
$env:PYTHONPATH="src"
python -m study_agent ingest
python -m study_agent benchmark --questions 10
python -m study_agent benchmark --questions 20
```
