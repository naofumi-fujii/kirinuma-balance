import { key } from './board.ts';
import { baseCost, CARDS, cpuPaid, legalTargets } from './cards/index.ts';
import { copyGame } from './enter.ts';
import { applyAction } from './game.ts';
import { pieceAt, unitLv } from './pieces.ts';
import { choosesCpu } from './rule-version.ts';
import type { Action, Game, Pos, Seat } from './types.ts';

export interface AnyCpuEffect { cpu: number; at: Pos; hp: [number, number]; lv?: [number, number] }

export function anyCpuEffect(S: Game, s: Seat, a: Action): AnyCpuEffect | null {
  if (a.type !== 'play') return null;
  const id = S.players[s].hand.find((c) => c.uid === a.card)?.id, at = a.targets[a.targets.length - 1], e = at && pieceAt(S, at);
  if (!id || !CARDS[id].anyCpu || !e) return null;
  const T = copyGame(S);
  if (!applyAction(T, s, a).ok) return null;
  const to = [...T.units, ...T.builds, ...T.foes].find((x) => x.id === e.id);
  return { cpu: cpuPaid(S, s, id, a.targets, a.cpu), at: { q: at.q, r: at.r }, hp: [e.hp, Math.max(0, to?.hp ?? 0)], ...(to && unitLv(to) !== unitLv(e) ? { lv: [unitLv(e), unitLv(to)] as [number, number] } : {}) };
}

function usesFrom(S: Game, s: Seat, uid: number, args: Pos[]): Pos[][] {
  const id = S.players[s].hand.find((c) => c.uid === uid)!.id;
  return args.length < CARDS[id].steps.length ? legalTargets(S, s, uid, args).flatMap((t) => usesFrom(S, s, uid, [...args, { q: t.q, r: t.r }])) : [args];
}

export function anyCpuEffects(S: Game, s: Seat, uid: number, args: Pos[], cpu?: number): Map<string, AnyCpuEffect> {
  const id = S.players[s].hand.find((c) => c.uid === uid)?.id;
  if (!id || !CARDS[id].anyCpu) return new Map();
  const all = usesFrom(S, s, uid, args).flatMap((targets): AnyCpuEffect[] => { const x = anyCpuEffect(S, s, { type: 'play', card: uid, targets, ...(cpu === undefined ? {} : { cpu }) }); return x ? [x] : []; });
  return new Map(all.map((x) => [key(x.at), x]));
}

export function cpuChoice(S: Game, s: Seat, uid: number, args: Pos[]): { step: number; max: number } | null {
  const id = S.players[s].hand.find((c) => c.uid === uid)?.id;
  if (!id || !CARDS[id].anyCpu || !choosesCpu(S)) return null;
  const max = Math.max(0, ...usesFrom(S, s, uid, args).map((a) => cpuPaid(S, s, id, a)));
  return max ? { step: baseCost(S, id), max } : null;
}
