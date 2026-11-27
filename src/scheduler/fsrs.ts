/**
 * FSRS-4.5（DSR 模型）间隔重复调度器：对应原 Python 版 study_agent/scheduler/fsrs.py。
 * 零依赖、忠实实现 17 权重 FSRS-4.5 公式。
 */
import {
  PRIORITY_WEIGHT,
  type FSRSState,
  type KnowledgeCard,
} from "../models.ts";

/** 标准 FSRS-4.5 默认 17 权重 (w0..w16) */
export const FSRS45_DEFAULT_WEIGHTS: readonly number[] = [
  0.4872, 1.4003, 3.7145, 13.8206, // w0..w3: 初始稳定性 S0(1..4)
  5.1618, 1.2298, // w4..w5: 初始难度 D0
  0.8975, 0.031, // w6..w7: 难度增量与均值回归
  1.6474, 0.1367, 1.0461, // w8..w10: 记忆保持稳定性增长
  2.1072, 0.0793, 0.3246, 1.587, // w11..w14: 遗忘稳定性
  0.2272, 2.8755, // w15..w16: hard 惩罚与 easy 奖励
];

const DAY_MS = 86400000;

function clamp(val: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, val));
}

export class FSRSScheduler {
  private readonly w: readonly number[];
  readonly desiredRetention: number;
  readonly maxIntervalDays: number;

  constructor(
    weights: readonly number[] = FSRS45_DEFAULT_WEIGHTS,
    desiredRetention = 0.9,
    maxIntervalDays = 180,
  ) {
    if (weights.length !== 17) {
      throw new Error("FSRS-4.5 requires exactly 17 weights");
    }
    this.w = weights;
    this.desiredRetention = clamp(desiredRetention, 0.7, 0.97);
    this.maxIntervalDays = maxIntervalDays;
  }

  /** 遗忘曲线 R(t, S) = (1 + t / (9 * S))^-1。 */
  retrievability(elapsedDays: number, stability: number): number {
    if (stability <= 0) {
      return 0.0;
    }
    const t = Math.max(0.0, elapsedDays);
    return (1.0 + t / (9.0 * stability)) ** -1.0;
  }

  /** 反解 R(t, S) = desired_retention => t = 9 * S * (1/R - 1)。 */
  nextIntervalDays(stability: number): number {
    const raw = 9.0 * stability * (1.0 / this.desiredRetention - 1.0);
    return clamp(raw, 0.25, this.maxIntervalDays);
  }

  private initStability(rating: number): number {
    return Math.max(0.1, this.w[rating - 1] ?? 0.1);
  }

  private initDifficulty(rating: number): number {
    const d0 = this.w[4]! - Math.exp(this.w[5]! * (rating - 1)) + 1.0;
    return clamp(d0, 1.0, 10.0);
  }

  private nextDifficulty(d: number, rating: number): number {
    const delta = -this.w[6]! * (rating - 3);
    const d0Easy = this.initDifficulty(4);
    const nextD = this.w[7]! * d0Easy + (1.0 - this.w[7]!) * (d + delta);
    return clamp(nextD, 1.0, 10.0);
  }

  private nextRecallStability(d: number, s: number, r: number, rating: number): number {
    const hardPenalty = rating === 2 ? this.w[15]! : 1.0;
    const easyBonus = rating === 4 ? this.w[16]! : 1.0;
    const inc =
      Math.exp(this.w[8]!) *
      (11.0 - d) *
      s ** -this.w[9]! *
      (Math.exp(this.w[10]! * (1.0 - r)) - 1.0) *
      hardPenalty *
      easyBonus;
    return Math.max(0.1, s * (inc + 1.0));
  }

  private nextForgetStability(d: number, s: number, r: number): number {
    const sF =
      this.w[11]! *
      d ** -this.w[12]! *
      ((s + 1.0) ** this.w[13]! - 1.0) *
      Math.exp(this.w[14]! * (1.0 - r));
    return clamp(sF, 0.1, s);
  }

  /**
   * 计算一次复习后的 FSRS 状态（rating: 1=Again, 2=Hard, 3=Good, 4=Easy）。
   */
  review(state: FSRSState, rating: number, now: Date = new Date()): FSRSState {
    if (![1, 2, 3, 4].includes(rating)) {
      throw new Error("Rating must be in {1, 2, 3, 4}");
    }

    let newS: number;
    let newD: number;
    let newLapses: number;

    if (state.reps === 0 || state.stability <= 0) {
      newS = this.initStability(rating);
      newD = this.initDifficulty(rating);
      newLapses = state.lapses + (rating === 1 ? 1 : 0);
    } else {
      let elapsed = 0.0;
      if (state.lastReviewAt !== null) {
        elapsed = Math.max(0.0, (now.getTime() - state.lastReviewAt.getTime()) / DAY_MS);
      }
      const r = this.retrievability(elapsed, state.stability);
      newD = this.nextDifficulty(state.difficulty, rating);
      if (rating === 1) {
        newS = this.nextForgetStability(newD, state.stability, r);
        newLapses = state.lapses + 1;
      } else {
        newS = this.nextRecallStability(newD, state.stability, r, rating);
        newLapses = state.lapses;
      }
    }

    const intervalDays = rating === 1 ? 0.25 : this.nextIntervalDays(newS);
    return {
      stability: Math.round(newS * 1e4) / 1e4,
      difficulty: Math.round(newD * 1e4) / 1e4,
      reps: state.reps + 1,
      lapses: newLapses,
      lastReviewAt: now,
      dueAt: new Date(now.getTime() + intervalDays * DAY_MS),
    };
  }

  /**
   * 复习紧急度评分：分数越高越应尽快复习。
   * 融合 FSRS 遗忘紧急度 + 薄弱点加权 + 优先级权重。
   */
  urgencyScore(card: KnowledgeCard, now: Date = new Date()): number {
    const pWeight = PRIORITY_WEIGHT[card.priority];
    const weaknessBoost = 0.35 * Math.min(card.weaknessCount, 3);

    if (card.fsrs.reps === 0 || card.fsrs.lastReviewAt === null) {
      // 新卡片：中高基础优先级，让新笔记顺畅进入复习轮换
      return (0.85 + weaknessBoost) * pWeight;
    }

    const elapsed = Math.max(
      0.0,
      (now.getTime() - card.fsrs.lastReviewAt.getTime()) / DAY_MS,
    );
    const r = this.retrievability(elapsed, card.fsrs.stability);
    let overdueBoost = 0.0;
    if (card.fsrs.dueAt !== null && now.getTime() >= card.fsrs.dueAt.getTime()) {
      const overdueDays = (now.getTime() - card.fsrs.dueAt.getTime()) / DAY_MS;
      overdueBoost = Math.min(1.0, 0.3 + 0.15 * overdueDays);
    }

    return ((1.0 - r) + overdueBoost + weaknessBoost) * pWeight;
  }
}

/** L1 -> L4 渐进掌握度升降级。 */
export function nextDifficultyLevel(currentLevel: number, rating: number): number {
  if (rating === 1) {
    return Math.max(1, currentLevel - 1);
  }
  if (rating === 2) {
    return currentLevel;
  }
  return Math.min(4, currentLevel + 1);
}

/** 按紧急度排序并做领域交错（Interleaving）选出 Top-K 复习卡片。 */
export function selectReviewQueue(
  cards: KnowledgeCard[],
  scheduler: FSRSScheduler,
  limit = 5,
  interleaveDomains = true,
  now: Date = new Date(),
): KnowledgeCard[] {
  if (cards.length === 0 || limit <= 0) {
    return [];
  }
  const scored = [...cards].sort(
    (a, b) => scheduler.urgencyScore(b, now) - scheduler.urgencyScore(a, now),
  );
  if (!interleaveDomains || scored.length <= 2) {
    return scored.slice(0, limit);
  }

  // 贪心交错：有备选时避免相邻两张卡片属于同一领域
  const selected: KnowledgeCard[] = [];
  const remaining = [...scored];
  let lastDomain: string | null = null;
  while (remaining.length > 0 && selected.length < limit) {
    let pickIdx = 0;
    if (lastDomain !== null) {
      for (let idx = 0; idx < Math.min(6, remaining.length); idx++) {
        if (remaining[idx]!.domain !== lastDomain) {
          pickIdx = idx;
          break;
        }
      }
    }
    const chosen = remaining.splice(pickIdx, 1)[0]!;
    selected.push(chosen);
    lastDomain = chosen.domain;
  }
  return selected;
}
