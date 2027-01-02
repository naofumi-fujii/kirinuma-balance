import { disk, key, radiusOf } from './board.ts';
import { BUILD } from './defs.ts';
import { copyGame } from './enter.ts';
import { applyAction } from './game.ts';
import { againLeft, canDash, canStep, isEmpty, isLocked, moveTargets, passable, pieceAt } from './pieces.ts';
import type { Game, Pos, Unit } from './types.ts';

export interface Reach { walk: Pos[]; kill: Pos[] }

const heroIn = (S: Game, id: number): Unit | undefined => S.units.find((u) => u.id === id);

function untilStep(S: Game, id: number): Game | null {
  const T = copyGame(S);
  delete T.respawns;
  for (let n = 0; n <= 2 * T.players.length; n++) {
    const u = heroIn(T, id);
    if (T.result || !u) return null;
    if (u.owner === T.cur && canStep(T, u)) return T;
    applyAction(T, T.cur, { type: 'end' });
  }
  return null;
}
const sigOf = (S: Game, u: Unit): string => [key(u), u.hp, u.moves, u.again, u.kills, u.dashed, ...[...S.units, ...S.builds, ...S.foes].map((e) => `${e.id}:${e.hp}${e.auto && e.near ? `(${e.near})` : ''}${e.owner === u.owner && !BUILD[e.kind] ? `@${key(e)}` : ''}`)].join(' ');

export function heroReach(S: Game, id: number): Reach {
  const now = heroIn(S, id), T = now && isLocked(S, now) ? null : untilStep(S, id), walk = new Map<string, Pos>(), kill = new Map<string, Pos>();
  if (!T) return { walk: [], kill: [] };
  const from = heroIn(T, id)!, base = from.moves + Number(canDash(T, from)), start = key(from), seen = new Set<string>();
  const done = (N: Game, u: Unit, free: boolean) => disk(u, u.moves + againLeft(N, u) + Number(canDash(N, u)), radiusOf(N)).every((t) => { const k = key(t); return walk.has(k) || (!free && kill.has(k)) || k === start || !passable(N, t); });
  for (let step = 1, front = [{ S: T, free: true }]; front.length; step++) {
    const next: typeof front = [];
    for (const at of front) {
      const u = heroIn(at.S, id)!;
      if (done(at.S, u, at.free && step <= base)) continue;
      for (const to of moveTargets(at.S, u)) {
        const N = copyGame(at.S), free = at.free && step <= base && (isEmpty(T, to) || pieceAt(T, to)?.owner === u.owner), k = key(to);
        applyAction(N, u.owner, { type: 'move', from: { q: u.q, r: u.r }, to });
        if (k !== start) (free ? walk : kill).set(k, { q: to.q, r: to.r });
        const v = heroIn(N, id);
        if (N.result || !v || !canStep(N, v)) continue;
        const sig = sigOf(N, v);
        if (seen.has(`true ${sig}`) || seen.has(`${free} ${sig}`)) continue;
        seen.add(`${free} ${sig}`);
        next.push({ S: N, free });
      }
    }
    front = next;
  }
  return { walk: [...walk.values()], kill: [...kill].filter(([k]) => !walk.has(k)).map(([, t]) => t) };
}
