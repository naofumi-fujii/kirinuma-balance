import type { Pos, Game, GameMode, Seat } from './types.ts';

export const RADIUS = 4;
export const RADIUS_4P = 5;
export const DIRS: [number, number][] = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

export const key = (p: Pos) => p.q + ',' + p.r;
export const inB = (q: number, r: number, radius = RADIUS) => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) <= radius;
export const hd = (a: Pos, b: Pos) => (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2;
const tileCache: Record<number, Pos[]> = {};
export function tilesOf(radius = RADIUS): Pos[] {
  if (tileCache[radius]) return tileCache[radius];
  const t: Pos[] = [];
  for (let r = -radius; r <= radius; r++) for (let q = -radius; q <= radius; q++) if (inB(q, r, radius)) t.push({ q, r });
  return (tileCache[radius] = t);
}
export const TILES = tilesOf(RADIUS);
export const neighbors = (p: Pos, radius = RADIUS): Pos[] => DIRS.map(([dq, dr]) => ({ q: p.q + dq, r: p.r + dr })).filter((t) => inB(t.q, t.r, radius));
export const modeOf = (S: Pick<Game, 'mode'>): GameMode => S.mode ?? 'duel';
export const seatCount = (mode: GameMode) => (mode === 'duel' ? 2 : 4);
export const radiusOf = (S: Pick<Game, 'radius'>) => S.radius ?? RADIUS;
export const boardTiles = (S: Pick<Game, 'radius'>) => tilesOf(radiusOf(S));
export const teamOf = (S: Pick<Game, 'mode'>, s: Seat) => (modeOf(S) === 'team' ? s % 2 : s);
export const allied = (S: Pick<Game, 'mode'>, a: Seat | null, b: Seat | null) => a !== null && b !== null && teamOf(S, a) === teamOf(S, b);
export const isEnemy = (S: Pick<Game, 'mode'>, s: Seat, owner: Seat | null) => owner !== null && !allied(S, s, owner);
export const isOut = (S: Pick<Game, 'fallen'>, s: Seat) => !!S.fallen?.some((x) => x.seat === s);
export const aliveSeats = (S: Pick<Game, 'players' | 'fallen'>): Seat[] => S.players.map((_, x) => x).filter((x) => !isOut(S, x));
export const opponentsOf = (S: Pick<Game, 'mode' | 'fallen'>, s: Seat): Seat[] => [...Array(seatCount(modeOf(S))).keys()].filter((x) => !allied(S, s, x) && !isOut(S, x));

export type TileMap = (p: Pos) => Pos;
const z = (x: number) => x || 0;
const ID: TileMap = (p) => ({ q: p.q, r: p.r });
const mirror: TileMap = (p) => ({ q: z(-p.q), r: z(-p.r) });
const flip: TileMap = (p) => ({ q: z(-p.q), r: z(p.q + p.r) });
const flipMirror: TileMap = (p) => ({ q: z(p.q), r: z(-p.q - p.r) });
export const SEAT_MAPS: Record<GameMode, TileMap[]> = { duel: [ID, mirror], ffa: [ID, flip, mirror, flipMirror], team: [ID, mirror, flip, flipMirror] };
export const seatMap = (S: Pick<Game, 'mode'>, s: Seat) => SEAT_MAPS[modeOf(S)][s];
export function seatView(mode: GameMode, s: Seat): { map: TileMap; seat: (x: Seat) => Seat } {
  const maps = SEAT_MAPS[mode], f = maps[s], home = homeOf(mode).base;
  return { map: f, seat: (x) => { const t = f(maps[x](home)); return maps.findIndex((g) => same(g(home), t)); } };
}
export type SeatPlace = 'south' | 'north' | 'southwest' | 'southeast' | 'northeast' | 'northwest';
export function seatPlace(mode: GameMode, s: Seat): SeatPlace {
  if (mode === 'duel') return s === 0 ? 'south' : 'north';
  const f = SEAT_MAPS[mode][s];
  return f === ID ? 'southwest' : f === flip ? 'southeast' : f === mirror ? 'northeast' : 'northwest';
}
const PLACE_NAME: Record<SeatPlace, string> = { south: '南', north: '北', southwest: '南西', southeast: '南東', northeast: '北東', northwest: '北西' };
export const placeName = (mode: GameMode, s: Seat) => PLACE_NAME[seatPlace(mode, s)];
const seatDirs = (S: Pick<Game, 'mode'>, s: Seat): [number, number][] => DIRS.map(([dq, dr]) => { const p = seatMap(S, s)({ q: dq, r: dr }); return [p.q, p.r]; });
export const neighborsFrom = (S: Game, p: Pos, s: Seat): Pos[] => seatDirs(S, s).map(([dq, dr]) => ({ q: p.q + dq, r: p.r + dr })).filter((t) => inB(t.q, t.r, radiusOf(S)));
export const seatTileOrder = (S: Pick<Game, 'mode'>, s: Seat) => { const f = seatMap(S, s); return (a: Pos, b: Pos) => { const x = f(a), y = f(b); return x.r - y.r || x.q - y.q; }; };
export const disk = (p: Pos, n: number, radius = RADIUS) => tilesOf(radius).filter((t) => hd(p, t) <= n);
export const same = (a: Pos, b: Pos) => a.q === b.q && a.r === b.r;
export const P = (q: number, r: number): Pos => ({ q, r });
const HOMES: Record<'two' | 'four', { base: Pos; guard: Pos }> = { two: { base: P(-2, 4), guard: P(-2, 3) }, four: { base: P(-3, 5), guard: P(-2, 4) } };
export const homeOf = (mode: GameMode) => HOMES[mode === 'duel' ? 'two' : 'four'];
