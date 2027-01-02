import { createGame, applyAction, baseOf, turnLimitOf, coreHpOf, BASE_HP } from './engine.ts';
import type { GameOpts, Game, Result, Seat, Action } from './engine.ts';
import { evaluate, handValue } from './cpu.ts';

export interface ReviewPoint { turn: number; p: number; core: number[] }

export interface Tracker { hand: boolean; turn: number; d: number; points: ReviewPoint[] }

export function liveAudience(x: { four: boolean; tutorial: boolean; cpu: boolean; humans: number }): { seats: boolean; watchers: boolean } {
  const duel = !x.four && !x.tutorial;
  return { seats: duel && x.cpu, watchers: duel && x.humans <= 1 };
}

export const REVIEW_SCALE = 100;
const WIDE_CORE_HP = 70;
export const reviewScale = (coreHp: number) => REVIEW_SCALE * Math.max(1, coreHp / WIDE_CORE_HP);

export function scoreDiff(S: Game, hand = true): number {
  const B = S.result ? { ...S, result: null } : S;
  const v = (s: Seat) => evaluate(B, s) - (hand ? 0 : handValue(B, s));
  return (v(0) - v(1)) / 2;
}

export function shareOf(d: number, coreHp = BASE_HP): number {
  return 1 / (1 + Math.exp(-d / reviewScale(coreHp)));
}

export const LIMIT_BLEND_TURNS = 10;
const CORE_SCALE = 2;

function pointOf(S: Game, turn: number, d: number, prev: number): ReviewPoint {
  const limit = turnLimitOf(S), core = [0, 1].map((s) => Math.max(0, baseOf(S, s).hp));
  let p = shareOf((d + prev) / 2, coreHpOf(S));
  if (limit !== null) {
    const w = Math.min(1, Math.max(0, 1 - (limit - turn) / LIMIT_BLEND_TURNS));
    p = (1 - w) * p + w / (1 + Math.exp(-(core[0] - core[1]) / CORE_SCALE));
  }
  return { turn, p, core };
}

function startTracker(S: Game, hand: boolean): Tracker {
  const d = scoreDiff(S, hand);
  return { hand, turn: S.turn, d, points: [pointOf(S, 0, d, d)] };
}

export function trackTurn(t: Tracker, S: Game): boolean {
  if (S.turn === t.turn) return false;
  const d = scoreDiff(S, t.hand);
  t.points.push(pointOf(S, t.turn, d, t.d));
  t.turn = S.turn;
  t.d = d;
  return true;
}

function replay(seed: number, opts: GameOpts, moves: { seat: Seat; action: Action; timeout?: boolean }[], hand: boolean) {
  const S = createGame(seed, opts);
  const t = startTracker(S, hand);
  for (const m of moves) {
    if (!applyAction(S, m.seat, m.action, m.timeout ? { timeout: true } : {}).ok) continue;
    if (S.result) break;
    trackTurn(t, S);
  }
  return { S, t };
}

export function liveTracker(seed: number, opts: GameOpts, moves: { seat: Seat; action: Action; timeout?: boolean }[]): Tracker {
  return replay(seed, opts, moves, false).t;
}

export function reviewSeries(seed: number, opts: GameOpts, moves: { seat: Seat; action: Action; timeout?: boolean }[], result: Result): ReviewPoint[] {
  const { S, t } = replay(seed, opts, moves, true);
  const last = pointOf(S, result.turn, scoreDiff(S), t.d);
  if (result.winner !== null) last.p = result.winner === 0 ? 1 : 0;
  else if (result.reason !== 'abandoned') last.p = 0.5;
  return [...t.points, last];
}
