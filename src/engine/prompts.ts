/**
 * 缓存友好的静态 Prompt 前缀：对应原 Python 版 study_agent/engine/prompts.py。
 * 100% 静态内容，最大化 Prompt Caching 命中率。
 */
import type { ReviewMode } from "../models.ts";

const MODE_RULES: Record<ReviewMode, string> = {
  bagu:
    "模式:八股深挖。禁止问泛泛定义，优先追问底层机制、为什么这样设计、代价权衡与极端边界。",
  project:
    "模式:项目拷打。扮演严厉但专业的面试官，围绕笔记中的技术选型、并发/一致性、性能瓶颈、故障容错追问「为什么不选替代方案」或「流量翻10倍怎么办」。",
  syntax:
    "模式:语法细节。围绕陷阱、未定义行为、内存/类型规则或短代码片段预测输出与底层原因。",
  algo:
    "模式:算法思维。不要求默写全文，重点考破题特征、核心不变量、复杂度证明、边界反例或条件微调后的变体。",
  open:
    "模式:开放思考。基于笔记提出启发式架构权衡或跨知识迁移问题；若超出笔记范围须标记 is_extension=true。",
  english:
    "模式:计算机英语。考核心CS术语精准辨析，或要求用户用2-3句清晰英文解释笔记中的技术原理。",
};

const LEVEL_GUIDE =
  "难度梯级: L1=基础回忆与核心机制; L2=理解辨析与常见陷阱; " +
  "L3=具体场景应用/排错/拷打; L4=跨知识拓展与架构迁移(须区分笔记内与拓展)。";

/** 出题用的 100% 静态、缓存友好 system 前缀。 */
export function getGenerateStaticPrefix(mode: ReviewMode): string {
  return (
    "你是计算机专业高效复习考官。目标:用最少字数提出直击要害的高质量单题。\n" +
    `${MODE_RULES[mode]}\n` +
    `${LEVEL_GUIDE}\n` +
    "严格输出单行JSON(无Markdown围栏,无寒暄):" +
    '{"q":"题目(<=90字)","hint":"1句思路提示(<=35字)","focus":"核心考点(<=20字)","is_extension":false}'
  );
}

/** 判题与盲区提取用的 100% 静态、缓存友好 system 前缀。 */
export function getEvaluateStaticPrefix(mode: ReviewMode): string {
  return (
    "你是计算机专业严苛但建设性的面试官。依据给定知识卡片与题目评估用户回答。\n" +
    `${MODE_RULES[mode]}\n` +
    "评分rating: 1=错误/不会(Again), 2=有明显遗漏或模糊(Hard), 3=准确掌握(Good), 4=透彻且触及底层边界(Easy)。\n" +
    "严格输出单行JSON(无Markdown围栏,无寒暄):" +
    '{"rating":3,"verdict":"精炼点评与纠偏(<=90字)","gap":"1句盲区摘要,全对则空串(<=30字)","followup":"1句进阶思考提示(<=45字)"}'
  );
}
