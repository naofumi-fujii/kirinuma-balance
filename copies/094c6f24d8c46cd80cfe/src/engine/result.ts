import { aliveSeats, allied, isEnemy, opponentsOf, modeOf, isOut } from './board.ts';
import { log } from './effects.ts';
import { baseOf } from './pieces.ts';
import type { Game, Seat, EndReason, Result } from './types.ts';

export function finish(S: Game, winner: Seat | null, reason: EndReason, extra: Pick<Result, 'lost' | 'by'> = {}, score?: (s: Seat) => number[]) {
  if (S.result) return;
  const ranks = S.survival ? { ranks: finalRanks(S, score) } : {};
  S.result = { winner, reason, turn: S.turn, ...extra, ...ranks };
}
function finalRanks(S: Game, score?: (s: Seat) => number[]): (number | null)[] {
  const ranks = ranksOf(S), left = aliveSeats(S);
  if (!score && left.length > 1) return ranks;
  const v = new Map(left.map((x) => [x, score?.(x) ?? []]));
  const above = (a: number[], b: number[]) => { const i = a.findIndex((x, j) => x !== b[j]); return i >= 0 && a[i] > b[i]; };
  for (const x of left) ranks[x] = 1 + left.filter((y) => above(v.get(y)!, v.get(x)!)).length;
  return ranks;
}
export function ranksOf(S: Pick<Game, 'players' | 'fallen' | 'result'>): (number | null)[] {
  if (S.result?.ranks) return S.result.ranks;
  const n = S.players.length;
  return S.players.map((_, s) => { const i = (S.fallen ?? []).findIndex((x) => x.seat === s); return i < 0 ? null : n - i; });
}
export function coreLeader(S: Game, seats: Seat[]): Seat | null {
  return leaderBy(S, seats, (y) => baseOf(S, y).hp);
}
export function leaderBy(S: Game, seats: Seat[], value: (s: Seat) => number): Seat | null {
  const score = (x: Seat) => seats.filter((y) => allied(S, x, y)).reduce((a, y) => a + value(y), 0);
  const best = Math.max(...seats.map(score));
  const top = seats.filter((x) => score(x) === best);
  return top.every((x) => allied(S, x, top[0])) ? top[0] : null;
}
export function limitUnitCount(S: Pick<Game, 'units'>, s: Seat, fresh: ReadonlySet<number> = new Set()) {
  return S.units.filter((u) => u.owner === s && !fresh.has(u.id)).length;
}
export function limitCore(S: Pick<Game, 'limitHp'>, s: Seat) {
  return (S.limitHp ?? []).reduce((a, hp) => a + hp[s], 0);
}
export function limitLeader(S: Game, seats: Seat[], fresh: ReadonlySet<number>): Seat | null {
  const byCore = leaderBy(S, seats, (y) => limitCore(S, y));
  if (byCore !== null) return byCore;
  const core = (x: Seat) => seats.filter((y) => allied(S, x, y)).reduce((a, y) => a + limitCore(S, y), 0);
  const best = Math.max(...seats.map(core));
  const tied = seats.filter((x) => core(x) === best);
  return leaderBy(S, tied, (y) => limitUnitCount(S, y, fresh));
}
export function baseWinner(S: Game, owner: Seat, by: Seat | null): Seat | null {
  if (by !== null && isEnemy(S, owner, by)) return by;
  const rest = opponentsOf(S, owner);
  return modeOf(S) === 'ffa' ? coreLeader(S, rest) : rest[0];
}
export function winnersOf(S: Pick<Game, 'mode' | 'players'>, result: Result): Seat[] {
  const w = result.winner;
  if (w === null) return [];
  return S.players.map((_, x) => x).filter((x) => modeOf(S) === 'team' ? allied(S, x, w) : x === w);
}
export function abandon(S: Game) {
  if (S.result) return;
  finish(S, null, 'abandoned');
  log(S, null, '人がいなくなったので、対戦を打ち切った。');
}
export function endResigned(S: Game, cpuSeats: readonly Seat[]): boolean {
  const resigned = S.resigned ?? [];
  if (S.result || modeOf(S) === 'duel' || !S.players.every((_, x) => cpuSeats.includes(x) || resigned.includes(x) || isOut(S, x))) return false;
  const rest = aliveSeats(S).filter((x) => !resigned.includes(x));
  const clean = rest.filter((x) => !resigned.some((r) => allied(S, x, r)));
  finish(S, rest.length ? coreLeader(S, clean.length ? clean : rest) : null, 'resign', {}, (x) => [resigned.includes(x) ? 0 : 1, baseOf(S, x).hp]);
  log(S, null, '打つ人が全員リタイアしたので、対戦を終えた。');
  return true;
}
export function restart(S: Game, s: Seat) {
  if (S.result) return;
  finish(S, null, 'restart');
  log(S, s, '設定を変えてやり直すため、対戦を終えた。');
}
