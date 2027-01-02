import type { Action, Game, HandCard, Piece, Pos, Seat } from '../../src/engine.ts';
import type { EngineModule } from './stats.ts';

export type HandWhy = 'target' | 'cpu' | 'hero';
export type WayWhy = 'own' | 'foe' | 'cpu';

export interface Stuck { hand: HandWhy | null; way: WayWhy | null; dry: HandWhy | null; fresh: number | null; dead: number; left: number; drops: number; ops: number }

function aims(E: EngineModule, S: Game, s: Seat, c: HandCard, args: Pos[] = []): boolean {
  return args.length >= E.CARDS[c.id].steps.length || E.legalTargets(S, s, c.uid, args).some((t) => aims(E, S, s, c, [...args, t]));
}

export function handWhy(E: EngineModule, S: Game, s: Seat): HandWhy | null {
  const hand = S.players[s].hand, aimed = hand.filter((c) => aims(E, S, s, c));
  if (aimed.some((c) => E.cardCost(S, s, c.id) <= S.players[s].energy)) return null;
  return !E.ownsBot(S, s) ? 'hero' : aimed.length ? 'cpu' : 'target';
}

export function wayWhy(E: EngineModule, S: Game, s: Seat): WayWhy | null {
  const hero = S.units.find((u) => u.owner === s && E.canSteer(u) && !u.taken);
  if (hero ? E.canStep(S, hero) && E.moveTargets(S, hero).length : E.canSummon(S, s) && E.summonTiles(S, s).length) return null;
  const from = hero ?? E.baseOf(S, s), near = E.neighbors(from, E.radiusOf(S)).map((t) => E.pieceAt(S, t)).filter((x): x is Piece => !!x);
  if (!hero && E.summonTiles(S, s).length) return 'cpu';
  return near.some((x) => E.isEnemy(S, s, x.owner)) ? 'foe' : 'own';
}

export function startOf(E: EngineModule, S: Game, s: Seat, last: Set<number> | null): Stuck {
  return { hand: handWhy(E, S, s), way: wayWhy(E, S, s), dry: null, fresh: last && S.players[s].hand.filter((c) => !last.has(c.uid)).length, dead: 0, left: 0, drops: 0, ops: 0 };
}
export function countAction(E: EngineModule, S: Game, s: Seat, a: Action, k: Stuck, cards: number): Set<number> | null {
  const p = S.players[s], drop = (a.type === 'end' && a.discard) || [];
  k.ops += 1 + drop.length;
  if (a.type !== 'end') return null;
  k.dry = cards ? null : handWhy(E, S, s);
  k.dead = p.hand.filter((c) => !aims(E, S, s, c)).length;
  k.left = p.energy;
  k.drops = drop.length;
  return new Set(p.hand.map((c) => c.uid).filter((uid) => !drop.includes(uid)));
}

export interface Waits { worms: number; wormWaits: number; autos: number; autoWaits: number }
export function watchWaits(E: EngineModule, S: Game, s: Seat): () => Waits {
  const at = (e: Piece) => ({ id: e.id, q: e.q, r: e.r }), fxN = S.fxN;
  const worms = S.foes.filter((f) => f.owner !== null && f.intent).map(at), autos = S.units.filter((u) => u.owner === s && u.auto && !E.isSick(u)).map(at);
  return () => {
    const hits = S.fx.filter((f) => f.n > fxN), waits = (xs: typeof worms, now: Piece[]) => xs.filter((x) => now.some((e) => e.id === x.id && E.same(e, x)) && !hits.some((f) => f.from && E.same(f.from, x))).length;
    return { worms: worms.length, wormWaits: waits(worms, S.foes), autos: autos.length, autoWaits: waits(autos, S.units) };
  };
}

export function repeats(ts: (string | null)[]): number {
  return ts.filter((x, i) => x !== null && x === ts[i - 1] && x !== (ts[i - 2] ?? null)).length;
}
