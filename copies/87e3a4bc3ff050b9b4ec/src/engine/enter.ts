import { applyAction } from './game.ts';
import { unitAt } from './pieces.ts';
import type { Action, Fx, Game, Pos, Seat, Unit } from './types.ts';

export function copyGame(S: Game): Game {
  return {
    ...S,
    rigs: { ...S.rigs },
    players: S.players.map((p) => ({ ...p, hand: [...p.hand], drawPile: [...p.drawPile], discard: [...p.discard], exhausted: [...p.exhausted] })),
    units: S.units.map((u) => ({ ...u })),
    builds: S.builds.map((b) => (b.near ? { ...b, near: [...b.near] } : { ...b })),
    foes: S.foes.map((f) => ({ ...f })),
    ...(S.respawns ? { respawns: S.respawns.map((x) => ({ ...x })) } : {}),
    ...(S.limitHp ? { limitHp: [...S.limitHp] } : {}),
    logs: [],
    fx: [],
  };
}

export interface EnterDamage {
  ids: number;
  boom: number;
  booms: number;
  step: number;
  strikes: Fx[];
  bursts: Fx[];
  falls: Fx[];
  after: Game;
  unit?: Unit;
}

export function enterDamage(S: Game, s: Seat, a: Action): EnterDamage {
  const T = copyGame(S), from: Pos | undefined = a.type === 'move' ? a.from : a.type === 'play' ? a.targets[0] : undefined;
  const id = (from && unitAt(S, from)?.id) ?? S.uid;
  applyAction(T, s, a);
  const hits = T.fx.filter((f) => f.id === id), sum = (card: 'idsNear' | 'boom' | 'step') => hits.filter((f) => f.card === card).reduce((n, f) => n + f.dmg, 0);
  return { ids: sum('idsNear'), boom: sum('boom'), booms: hits.filter((f) => f.card === 'boom').length, step: sum('step'), strikes: T.fx.filter((f) => f.card === 'step' && f.by === s), bursts: T.fx.filter((f) => f.card === 'boom' && f.by === s), falls: fallsIn(T), after: T, unit: T.units.find((u) => u.id === id) };
}
const fallsIn = (T: Game): Fx[] => T.fx.filter((f) => f.card === 'backlash');
export function fallsOf(S: Game, s: Seat, a: Action): Fx[] {
  const T = copyGame(S);
  applyAction(T, s, a);
  return fallsIn(T);
}
