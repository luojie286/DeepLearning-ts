/**
 * Token 估算与限额截断：对应原 Python 版 study_agent/context/tokenizer.py。
 *
 * 校准过的零依赖 Token 估算器（CJK + 英文 + 代码），近似现代 BPE 分词器：
 * - CJK 字符：约 1.15 token/字
 * - ASCII 单词/标识符：约 1.25 token/词（长 camelCase/snake_case 拆分更多）
 * - 代码标点/运算符：约 0.65 token/符号
 */

const CJK_RE = /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/gu;
const WORD_RE = /[A-Za-z0-9_]+/gu;
const PUNCT_RE = /[^\sA-Za-z0-9_\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/gu;

function countMatches(text: string, re: RegExp): number {
  return text.match(re)?.length ?? 0;
}

/**
 * 对齐 Python `str.splitlines()` 语义：按 \r\n / \n / \r / \v / \f 等断行，
 * 且不产生末尾空行。
 */
export function splitLines(text: string): string[] {
  if (text === "") {
    return [];
  }
  const lines = text.split(/\r\n|[\n\r\v\f\x1c\x1d\x1e\u2028\u2029]/);
  if (lines.length > 1 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  return lines;
}

/** 读取文本时做通用换行归一化（对齐 Python 文本模式 open 的行为）。 */
export function normalizeNewlines(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

export function estimateTokens(text: string): number {
  if (!text) {
    return 0;
  }

  const cjkCount = countMatches(text, CJK_RE);
  const words = text.match(WORD_RE) ?? [];
  let wordTokens = 0.0;
  for (const w of words) {
    if (w.length <= 4) {
      wordTokens += 1.0;
    } else {
      wordTokens += Math.max(1.0, w.length / 3.8);
    }
  }
  const punctCount = countMatches(text, PUNCT_RE);

  const est = cjkCount * 1.15 + wordTokens + punctCount * 0.65;
  return Math.max(1, Math.ceil(est));
}

/** 在行/句边界处干净截断文本，使 Token 数不超过 maxTokens。 */
export function truncateToTokens(text: string, maxTokens: number): string {
  if (maxTokens <= 0 || !text) {
    return "";
  }
  if (estimateTokens(text) <= maxTokens) {
    return text;
  }

  const lines = splitLines(text);
  const kept: string[] = [];
  let used = 0;
  for (const line of lines) {
    const lineTokens = estimateTokens(line) + 1;
    if (used + lineTokens > maxTokens) {
      if (kept.length === 0) {
        // 单行超长：二分搜索字符前缀
        let lo = 0;
        let hi = line.length;
        while (lo < hi) {
          const mid = Math.floor((lo + hi + 1) / 2);
          if (estimateTokens(line.slice(0, mid) + "...") <= maxTokens) {
            lo = mid;
          } else {
            hi = mid - 1;
          }
        }
        return line.slice(0, lo) + "...";
      }
      break;
    }
    kept.push(line);
    used += lineTokens;
  }

  return kept.join("\n").replace(/\s+$/, "") + "\n...(truncated)";
}
