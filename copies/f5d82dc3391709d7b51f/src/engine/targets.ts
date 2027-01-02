import { hd, allied, isEnemy, inB, radiusOf, key, disk, boardTiles, neighbors, same, DIRS } from './board.ts';
import { SWAP_RANGE, KILL_TURNS, PIERCE_LEN, SUMMON_PER_TURN } from './constants.ts';
import { FOE, BUILD, UNIT } from './defs.ts';
import { energyRule } from './energy.ts';
import { isFixture, enemiesNear, isNeutral, ownsBot, ownsSingle, canCast, canSteer, isEmpty } from './pieces.ts';
import { isRig } from './rigs.ts';
import { bootsAtBuilds, bootsAtCore, heroCasts, locksStay, rootSkipsHeroes, rootSkipsWorms, swapsBuilds, swapsPlaces } from './rule-version.ts';
import type { Game, Seat, Pos, Piece, Build, Unit, Foe, Step, BuildKind, UnitKind } from './types.ts';

export function swapPartners(S: Game, s: Seat, u: Pos): Piece[] {
  const ok = (e: Piece) => (swapsBuilds(S) ? !staysPut(e) : !isFixture(e) || !allied(S, s, e.owner));
  return [...S.units, ...S.foes, ...S.builds].filter((e) => hd(e, u) >= 1 && hd(e, u) <= SWAP_RANGE && ok(e));
}
export const staysPut = (e: Piece): boolean => e.kind === 'base' || !!FOE[e.kind]?.nest;
export const stealable = (S: Pick<Game, 'rules'>, e: Piece): boolean => e.kind !== 'base' && !(FOE[e.kind] && rootSkipsWorms(S)) && !(UNIT[e.kind] && canSteer(e) && rootSkipsHeroes(S));
export function rootTargets(S: Game, s: Seat, u: Pos): Piece[] {
  return enemiesNear(S, s, u, 1).filter((e) => (isNeutral(e) ? !rootSkipsWorms(S) && !FOE[e.kind].nest && allied(S, s, e.target!) : stealable(S, e) && (e.safe === undefined || locksStay(S))));
}
export function killTargets(S: Game, s: Seat): Build[] {
  return S.builds.filter((b) => b.kind !== 'base' && isEnemy(S, s, b.owner) && (b.off ?? 0) < KILL_TURNS);
}
export const pingTargets = (S: Game, s: Seat): Piece[] => [...S.foes, ...S.units, ...S.builds].filter((e) => !allied(S, s, e.owner));
function straight(S: Pick<Game, 'terrain' | 'radius'>, from: Pos, dir: Pos, len: number): Pos[] {
  const dq = dir.q - from.q, dr = dir.r - from.r, out: Pos[] = [];
  for (let i = 1; i <= len; i++) {
    const t = { q: from.q + dq * i, r: from.r + dr * i };
    if (!inB(t.q, t.r, radiusOf(S)) || S.terrain[key(t)] === '#') break;
    out.push(t);
  }
  return out;
}
export const pierceLine = (S: Pick<Game, 'terrain' | 'radius'>, from: Pos, dir: Pos): Pos[] => straight(S, from, dir, PIERCE_LEN);
export const blastLines = (S: Pick<Game, 'terrain' | 'radius'>, at: Pos): Pos[][] => DIRS.map(([dq, dr]) => straight(S, at, { q: at.q + dq, r: at.r + dr }, Infinity));
export function blastCells(S: Pick<Game, 'terrain' | 'radius'>, kind: Piece['kind'], at: Pos): Pos[] {
  const { range } = BUILD[kind].blasts!;
  return range === 'lines' ? blastLines(S, at).flat() : disk(at, range, radiusOf(S)).filter((t) => !same(t, at) && S.terrain[key(t)] !== '#');
}

export const tile = (t: Pos): Pos => ({ q: t.q, r: t.r });
export function selUnit(filter?: (S: Game, s: Seat, u: Unit) => boolean): Step { return (S, s) => S.units.filter((u) => u.owner === s && (!filter || filter(S, s, u))).map(tile); }
export function selActor(filter?: (S: Game, s: Seat, u: Unit) => boolean): Step { return Object.assign(selUnit((S, s, u) => canCast(S, u) && (!filter || filter(S, s, u))), { actor: true }); }
export function selFoe(range: number | NonNullable<Step['foe']>, from: number): Step {
  const foe = typeof range === 'number' ? () => range : range;
  return Object.assign((S: Game, s: Seat, a: Pos[]) => enemiesNear(S, s, a[from], foe(S)).map(tile), { foe });
}
export function selMove(from: number): Step { return (S, s, a) => stepTiles(S, s, a[from]); }
export function selTileNear(n: number, from: number): Step { return (S, s, a) => disk(a[from], n, radiusOf(S)).map(tile); }
const beside = (S: Game, srcs: Build[]): Pos[] => boardTiles(S).filter((t) => isEmpty(S, t) && srcs.some((b) => hd(b, t) === 1)).map(tile);
export function selSummon(S: Game, s: Seat) { return beside(S, S.builds.filter((b) => b.owner === s && (bootsAtBuilds(S) || BUILD[b.kind].summon))); }
export function selSummonOne(kind: UnitKind): Step { return (S, s) => (ownsSingle(S, s, kind) ? [] : selSummon(S, s)); }
export const summonTiles = (S: Game, s: Seat): Pos[] => (bootsAtCore(S) ? beside(S, S.builds.filter((b) => b.owner === s && b.kind === 'base')) : selSummon(S, s));
export const canSummon = (S: Game, s: Seat) => S.players[s].energy >= energyRule(S).summon && (S.players[s].summons ?? 0) < SUMMON_PER_TURN && !ownsBot(S, s);
export function selBuildTile(kind: BuildKind): Step {
  return (S, s) => {
    if (ownsSingle(S, s, kind)) return [];
    const by = S.units.filter((u) => u.owner === s && (canCast(S, u) || !heroCasts(S)));
    return boardTiles(S).filter((t) => isEmpty(S, t) && !isRig(S, t) && by.some((u) => hd(u, t) === 1)).map(tile);
  };
}

export const swapMates = (S: Game, s: Seat, p: Pos): (Unit | Foe)[] => (swapsPlaces(S) ? [...S.units, ...S.foes].filter((e) => e.owner === s && hd(e, p) === 1) : []);
export const stepTiles = (S: Game, s: Seat, p: Pos): Pos[] => [...reachable(S, p, 1), ...swapMates(S, s, p).map(tile)];
export function reachable(S: Game, p: Pos, n: number) {
  const seen = new Set([key(p)]); let front = [p]; const out: Pos[] = [];
  for (let i = 0; i < n; i++) {
    const nx: Pos[] = [];
    for (const c of front) for (const t of neighbors(c, radiusOf(S))) {
      const k = key(t);
      if (seen.has(k) || !isEmpty(S, t)) continue;
      seen.add(k); nx.push(t); out.push(t);
    }
    front = nx;
  }
  return out;
}
