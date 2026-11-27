/**
 * LLM 提供者：对应原 Python 版 study_agent/engine/llm.py。
 * - OpenAICompatibleProvider：零依赖 OpenAI 兼容 Chat Completions 客户端（fetch），
 *   跟踪 Prompt Caching 用量（OpenAI prompt_tokens_details / DeepSeek prompt_cache_hit_tokens）
 * - OfflineMockProvider：确定性离线 CS 考官，0 API Key 可完整体验与测试
 */
import type { AppConfig } from "../config.ts";
import { estimateTokens } from "../context/tokenizer.ts";
import { pyRound } from "../util.ts";
import type { ContextPacket, ReviewMode } from "../models.ts";

/** 每百万 Token 的近似 USD 定价（仅用于观测性估算） */
const TIER_PRICING_PER_1M: Record<string, readonly [number, number, number]> = {
  // [input, cached_input, output]
  cheap: [0.15, 0.0375, 0.6],
  strong: [2.5, 0.625, 10.0],
  offline: [0.0, 0.0, 0.0],
};

export interface LLMResult {
  content: string;
  modelTier: string;
  modelName: string;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
}

/** 轻量任务路由到便宜模型，深度推理/拷打路由到强力模型。 */
export function chooseModelTier(mode: ReviewMode, level: number, operation: string): string {
  if (level >= 3) {
    return "strong";
  }
  if ((mode === "project" || mode === "open") && operation === "generate") {
    return "strong";
  }
  return "cheap";
}

export function estimateCostUsd(
  tier: string,
  inputTokens: number,
  cachedTokens: number,
  outputTokens: number,
): number {
  const [inPrice, cachePrice, outPrice] = TIER_PRICING_PER_1M[tier] ?? [0.15, 0.0375, 0.6];
  const uncached = Math.max(0, inputTokens - cachedTokens);
  const cost =
    (uncached * inPrice + cachedTokens * cachePrice + outputTokens * outPrice) / 1_000_000.0;
  return pyRound(cost, 6);
}

export interface LLMProvider {
  complete(packet: ContextPacket, operation: "generate" | "evaluate"): Promise<LLMResult>;
}

export class OpenAICompatibleProvider implements LLMProvider {
  private readonly config: AppConfig;
  private readonly timeoutSec: number;

  constructor(config: AppConfig, timeoutSec = 45) {
    this.config = config;
    this.timeoutSec = timeoutSec;
  }

  async complete(packet: ContextPacket, operation: "generate" | "evaluate"): Promise<LLMResult> {
    const tier = chooseModelTier(packet.mode, packet.level, operation);
    const modelName = tier === "strong" ? this.config.strongModel : this.config.cheapModel;
    const url = `${this.config.llmBaseUrl}/chat/completions`;

    const payload = {
      model: modelName,
      temperature: operation === "evaluate" ? 0.25 : 0.45,
      max_tokens: 220,
      messages: [
        { role: "system", content: packet.staticPrefix },
        { role: "user", content: packet.dynamicSuffix },
      ],
    };

    let resp: Response;
    try {
      resp = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.config.llmApiKey}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(this.timeoutSec * 1000),
      });
    } catch (exc) {
      throw new Error(`LLM API request failed: ${(exc as Error).message}`);
    }

    if (!resp.ok) {
      const errText = (await resp.text()).slice(0, 300);
      throw new Error(`LLM API HTTP ${resp.status}: ${errText}`);
    }

    const body = (await resp.json()) as Record<string, any>;
    const content = String(body.choices[0].message.content).trim();
    const usage = (body.usage ?? {}) as Record<string, any>;
    const inTok = Number(usage.prompt_tokens) || packet.prefixTokens + packet.suffixTokens;
    const outTok = Number(usage.completion_tokens) || estimateTokens(content);
    // OpenAI 使用 prompt_tokens_details.cached_tokens；DeepSeek 使用 prompt_cache_hit_tokens
    const details = (usage.prompt_tokens_details ?? {}) as Record<string, any>;
    const cachedTok = Number(details.cached_tokens) || Number(usage.prompt_cache_hit_tokens) || 0;

    return {
      content,
      modelTier: tier,
      modelName,
      inputTokens: inTok,
      cachedTokens: cachedTok,
      outputTokens: outTok,
      estimatedCostUsd: estimateCostUsd(tier, inTok, cachedTok, outTok),
    };
  }
}

const KEYWORD_STOP = new Set([
  "卡片", "要点", "陷阱", "权衡", "主题", "原文片段", "要求", "难度", "题目", "用户回答", "请出",
  "theory", "syntax", "new_tech", "project", "algorithm", "english",
]);

/**
 * 对齐 Python `json.dumps(obj, ensure_ascii=False)` 的默认分隔符（", " / ": "），
 * 保证离线模拟考官输出与原版逐字一致；仅用于本模块的扁平响应对象。
 */
function pyFlatJson(obj: Record<string, string | number | boolean>): string {
  const entries = Object.entries(obj).map(
    ([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`,
  );
  return "{" + entries.join(", ") + "}";
}

export class OfflineMockProvider implements LLMProvider {
  private readonly seenPrefixes = new Set<string>();

  private extractTopic(suffix: string): string {
    for (const line of suffix.split("\n")) {
      if (line.startsWith("[") && line.includes("]")) {
        return line.slice(line.indexOf("]") + 1).trim();
      }
      if (line.startsWith("【主题】")) {
        return line.replace("【主题】", "").trim();
      }
    }
    return "当前知识点";
  }

  private extractKeywords(suffix: string): string[] {
    // 仅从卡片上下文提取参考关键词，绝不包含用户回答
    let cardOnly = suffix;
    const qIdx = cardOnly.indexOf("【题目");
    if (qIdx >= 0) cardOnly = cardOnly.slice(0, qIdx);
    const reqIdx = cardOnly.indexOf("【要求】");
    if (reqIdx >= 0) cardOnly = cardOnly.slice(0, reqIdx);

    const en = cardOnly.match(/[A-Za-z][A-Za-z0-9_:+-]{2,}/g) ?? [];
    const zh = cardOnly.match(/[\u4e00-\u9fff]{2,5}/g) ?? [];
    const kws: string[] = [];
    for (const tok of [...en, ...zh]) {
      const low = tok.toLowerCase();
      if (KEYWORD_STOP.has(low) || KEYWORD_STOP.has(tok)) {
        continue;
      }
      if (!kws.some((k) => k.toLowerCase() === low)) {
        kws.push(tok);
      }
      if (kws.length >= 10) {
        break;
      }
    }
    return kws;
  }

  async complete(packet: ContextPacket, operation: "generate" | "evaluate"): Promise<LLMResult> {
    // 模拟服务商侧对重复静态前缀的 Prompt Caching
    const cachedTok = this.seenPrefixes.has(packet.staticPrefix) ? packet.prefixTokens : 0;
    this.seenPrefixes.add(packet.staticPrefix);

    const topic = this.extractTopic(packet.dynamicSuffix);
    const kws = this.extractKeywords(packet.dynamicSuffix);
    const anchor = kws[0] ?? topic;

    let respObj: Record<string, unknown>;
    if (operation === "generate") {
      const qMap: Record<ReviewMode, Record<number, string>> = {
        bagu: {
          1: `针对「${topic}」，简述其核心工作机制以及为什么要这样设计？`,
          2: `在「${topic}」中，设计上存在哪些关键权衡（Trade-off）或高频易错点？`,
          3: `假设线上系统在「${topic}」相关路径出现延迟抖动或异常，你会如何定位并解决？`,
          4: `【拓展】结合「${topic}」的底层原理，如果在高并发/大规模场景下演进架构，你会如何改进？`,
        },
        project: {
          1: `在你的项目「${topic}」中，为什么做出当前的技术选型？核心依据是什么？`,
          2: `追问「${topic}」：对比你放弃的替代方案，当前方案引入了什么代价，你是如何缓解的？`,
          3: `项目拷打「${topic}」：如果写入 QPS 翻 10 倍或发生节点宕机/网络分区，当前设计会暴露什么瓶颈？`,
          4: `【拓展拷打】如果要将「${topic}」从当前架构演进到更大规模的水平扩展方案，最棘手的一步是什么？`,
        },
        syntax: {
          1: `关于「${topic}」中的关键语法（如 ${anchor}），它的编译期/运行期本质是什么？`,
          2: `在「${topic}」里，哪种常见写法会导致静默退化或隐蔽 Bug？请说明触发原因。`,
          3: `给一段涉及「${topic}」的模板/业务代码排错：如何保证正确语义并避免多余拷贝或 UB？`,
          4: `【拓展】对比 C++/Rust/Go 等现代语言，为什么该语言在「${topic}」上选择了这种语法设计？`,
        },
        algo: {
          1: `「${topic}」的核心循环不变量是什么？为什么它的均摊时间复杂度成立？`,
          2: `实现「${topic}」时，有哪些最容易写错的边界条件（如相等元素、枚举顺序、哨兵）？`,
          3: `如果将「${topic}」的条件从严格大于改为大于等于，或数据变为环形数组，代码需如何调整？`,
          4: `【拓展】当数据规模扩大到无法一次装入内存（流式/分布式）时，「${topic}」的思路还能迁移吗？`,
        },
        open: {
          1: `用你自己的话概括「${topic}」解决的核心痛点是什么？`,
          2: `「${topic}」相比传统方案的本质权衡在哪里？什么场景下反而不要用它？`,
          3: `如果要把「${topic}」落地到你自己的工程系统里，最容易踩的工程失效坑是什么？`,
          4: `【拓展】结合「${topic}」，思考未来模型/硬件演进会如何改变这一方案的边界？`,
        },
        english: {
          1: `围绕「${topic}」，请精准区分其中最容易混淆的一组 CS 英文术语（如 ${anchor}）。`,
          2: `Please explain a core trade-off in '${topic}' in 2-3 clear English sentences.`,
          3: `在技术面试中，如何用简洁准确的英文向面试官解释「${topic}」里的关键工程取舍？`,
          4: `【Extension】Rewrite a paper-style sentence using terms from '${topic}' to describe a system bottleneck and mitigation.`,
        },
      };
      const lvl = Math.max(1, Math.min(4, packet.level));
      respObj = {
        q: qMap[packet.mode][lvl],
        hint: `重点围绕关键词：${kws.length > 0 ? kws.slice(0, 3).join(", ") : topic}`,
        focus: `${packet.mode}/L${lvl}`,
        is_extension: lvl === 4,
      };
    } else {
      // 通过概念覆盖率评估用户回答
      const marker = "【用户回答】";
      const markerIdx = packet.dynamicSuffix.lastIndexOf(marker);
      const ansPart =
        markerIdx >= 0 ? packet.dynamicSuffix.slice(markerIdx + marker.length).trim() : "";
      const ansLow = ansPart.toLowerCase();

      let rating: number;
      let verdict: string;
      let gap: string;
      let followup: string;

      if (!ansPart || ansPart.length < 8 || ["不知道", "不会", "pass", "skip"].includes(ansLow)) {
        rating = 1;
        verdict = "回答过短或未命中核心机制，建议回看卡片要点并重述因果链。";
        gap = `未掌握「${topic}」的核心机制与关键术语(${kws.slice(0, 2).join(", ")})`;
        followup = "先理清「为什么需要它」，再记忆具体步骤。";
      } else {
        const hits = kws.slice(0, 8).filter((k) => ansLow.includes(k.toLowerCase()));
        const hitRatio = hits.length / Math.max(1, Math.min(kws.length, 6));
        if (hitRatio >= 0.45 && ansPart.length >= 35) {
          rating = 4;
          verdict = `回答扎实，覆盖了关键点(${hits.slice(0, 4).join(", ")})，逻辑清晰。`;
          gap = "";
          followup = "可以尝试在更高难度(L3/L4)下结合极端故障或跨模块场景做迁移。";
        } else if (hitRatio >= 0.2 || ansPart.length >= 25) {
          rating = 3;
          verdict = `核心方向正确，命中了部分要点(${hits.slice(0, 3).join(", ") || "主干思路"})，细节可进一步精炼。`;
          gap = "";
          followup = "下次可补充具体的代价权衡或边界反例。";
        } else {
          rating = 2;
          const missing = kws.slice(0, 4).filter((k) => !ansLow.includes(k.toLowerCase()));
          verdict = "有基本印象，但关键机制或约束条件遗漏较多。";
          gap = `遗漏关键概念/边界: ${missing.slice(0, 3).join(", ")}`;
          followup = "尝试把触发条件、代价和解决方案串成完整因果链。";
        }
      }

      respObj = { rating, verdict, gap, followup };
    }

    const content = pyFlatJson(respObj as Record<string, string | number | boolean>);
    const outTok = estimateTokens(content);
    return {
      content,
      modelTier: "offline",
      modelName: "offline-mock-v1",
      inputTokens: packet.prefixTokens + packet.suffixTokens,
      cachedTokens: cachedTok,
      outputTokens: outTok,
      estimatedCostUsd: 0.0,
    };
  }
}
