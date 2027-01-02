import { allied, key, neighbors, radiusOf } from './board.ts';
import { UNIT } from './defs.ts';
import { log } from './effects.ts';
import { canSteer } from './pieces.ts';
import type { Game, Piece, Pos, Seat } from './types.ts';

export const isRig = (S: Pick<Game, 'terrain'>, p: Pos) => S.terrain[key(p)] === '$';
export const rigOwner = (S: Pick<Game, 'rigs'>, p: Pos): Seat | null => S.rigs[key(p)] ?? null;
export const rigCount = (S: Pick<Game, 'rigs'>, s: Seat): number => { let n = 0; for (const k in S.rigs) if (S.rigs[k] === s) n++; return n; };

export const rigsTaken = (S: Game, s: Seat, p: Pos): Pos[] => [p, ...neighbors(p, radiusOf(S))].filter((t) => isRig(S, t) && !allied(S, s, rigOwner(S, t)));

export function touchRigs(S: Game, e: Piece, walk = false) {
  if (e.owner === null || !UNIT[e.kind] || !canSteer(e)) return;
  const got = rigsTaken(S, e.owner, e);
  if (!got.length) return;
  for (const p of got) S.rigs[key(p)] = e.owner;
  log(S, e.owner, `${walk ? 'ランナーが動き、' : ''}マイニングリグを${got.length}つ、自分のものにした。`);
}
