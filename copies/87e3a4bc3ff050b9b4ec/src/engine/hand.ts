import { cardCost, CARDS, legalTargets } from './cards/index.ts';
import { HAND_KEEP, HAND_SIZE } from './constants.ts';
import { dropsHand } from './rule-version.ts';
import type { Action, Game, HandCard, Pos, Seat } from './types.ts';

export const handCounts = (S: Pick<Game, 'rules'>): { fill: number; keep: number | null } => (dropsHand(S) ? { fill: HAND_SIZE, keep: HAND_KEEP } : { fill: 5, keep: null });

export const startDraw = (S: Pick<Game, 'rules'>, n: number): number => Math.max(0, handCounts(S).fill - n);
export const nextDraw = (S: Pick<Game, 'rules'>, n: number): number => startDraw(S, Math.min(n, handCounts(S).keep ?? n));
export const dropCount = (S: Pick<Game, 'rules' | 'players'>, s: Seat): number => Math.max(0, S.players[s].hand.length - (handCounts(S).keep ?? Infinity));

export function hasTarget(S: Game, s: Seat, c: HandCard, args: Pos[] = []): boolean {
  return c.id in CARDS && (args.length >= CARDS[c.id].steps.length || legalTargets(S, s, c.uid, args).some((t) => hasTarget(S, s, c, [...args, t])));
}
export function autoDrop(S: Game, s: Seat): number[] {
  const n = dropCount(S, s);
  if (!n) return [];
  const rank = (c: HandCard) => (c.id in CARDS ? 1000 * Number(!hasTarget(S, s, c)) + cardCost(S, s, c.id) : 9999);
  return [...S.players[s].hand].sort((a, b) => rank(b) - rank(a)).slice(0, n).map((c) => c.uid);
}
export const withDiscard = (S: Game, s: Seat, a: Action): Action => (a?.type === 'end' && !a.discard && s === S.cur && dropCount(S, s) ? { ...a, discard: autoDrop(S, s) } : a);
export function dropError(S: Game, s: Seat, drop: unknown): string | null {
  const n = dropCount(S, s), hand = S.players[s].hand;
  if (!Array.isArray(drop) || new Set(drop).size !== drop.length || drop.some((uid) => !hand.some((c) => c.uid === uid))) return '捨てるカードが手札にありません。';
  if (drop.length === n) return null;
  return n ? `捨てるカードを${n}枚選んでください。` : '手札は捨てられません。';
}
