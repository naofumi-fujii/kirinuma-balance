import { hd, isEnemy, key, neighbors, radiusOf, same, seatTileOrder } from './board.ts';
import { towerEnter } from './auto-attack.ts';
import { AUTO_ATK, AUTO_STEPS, TOWER_DMG } from './constants.ts';
import { BUILD } from './defs.ts';
import { firewallBlock, hit, moveTo } from './effects.ts';
import { roadAhead, roadStep, stepToward } from './foes.ts';
import { entName, isArmed, isEmpty, isSick } from './pieces.ts';
import type { Build, Foe, Game, Intent, Piece, Pos, Seat, Unit } from './types.ts';

export interface AutoPlan { id: number; target: Piece; intent: Extract<Intent, { type: 'attack' | 'move' | 'rest' }>; tiles: Pos[]; boom?: Pos & { dmg: number } }

function walkDist(S: Game, p: Pos): Record<string, number> {
  const d: Record<string, number> = { [key(p)]: 0 };
  for (let front: Pos[] = [p]; front.length;) {
    const next: Pos[] = [];
    for (const c of front) for (const t of neighbors(c, radiusOf(S))) {
      const k = key(t);
      if (k in d || S.terrain[k] === '#') continue;
      d[k] = d[key(c)] + 1; next.push(t);
    }
    front = next;
  }
  return d;
}
export function autoTarget(S: Game, s: Seat, from: Pos): Piece | undefined {
  const bots: Piece[] = S.units.filter((u) => isEnemy(S, s, u.owner));
  const c = bots.length ? bots : S.builds.filter((b) => b.kind === 'base' && b.hp > 0 && isEnemy(S, s, b.owner));
  if (c.length < 2) return c[0];
  const d = walkDist(S, from), order = seatTileOrder(S, s), far = (e: Piece) => d[key(e)] ?? 1000 + hd(from, e);
  return [...c].sort((a, b) => far(a) - far(b) || a.hp - b.hp || order(a, b))[0];
}
export function contactsOf(S: Game, u: Unit): Piece[] {
  const order = seatTileOrder(S, u.owner);
  return [...S.units, ...S.builds, ...S.foes].filter((e) => hd(e, u) === 1 && e.hp > 0 && isEnemy(S, u.owner, e.owner)).sort((a, b) => a.hp - b.hp || order(a, b));
}
function planOne(S: Game, u: Unit): (AutoPlan & { wall?: Piece }) | null {
  const target = autoTarget(S, u.owner, u);
  if (!target) return null;
  const rest: Game = { ...S, units: S.units.filter((x) => x !== u) }, tiles: Pos[] = [];
  for (let at: Pos = u; tiles.length < AUTO_STEPS && !contactsOf(rest, { ...u, q: at.q, r: at.r }).length;) {
    const step = stepToward(rest, at, target, 1, new Set(), u.owner);
    if (!step) break;
    tiles.push(step); at = step;
  }
  if (tiles.length) { const { q, r } = tiles[tiles.length - 1]; return { id: u.id, target, intent: { type: 'move', q, r }, tiles }; }
  const order = seatTileOrder(S, u.owner), ahead = roadAhead(rest, u, target, 1, u.owner);
  const wall = S.foes.filter((e) => e.owner === null && (ahead ? ahead.some((t) => same(t, e)) : hd(e, u) === 1)).sort((a, b) => hd(a, target) - hd(b, target) || order(a, b))[0];
  return { id: u.id, target, intent: { type: 'rest' }, tiles, ...(wall ? { wall } : {}) };
}
function march(S: Game, s: Seat): ReturnType<typeof planOne>[] {
  return S.units.filter((u) => u.auto && u.owner === s && !isSick(u)).sort(seatTileOrder(S, s)).map((u) => {
    const [e] = contactsOf(S, u);
    if (e) return { id: u.id, target: e, intent: { type: 'rest' }, tiles: [] };
    const p = planOne(S, u);
    if (p?.intent.type === 'move') moveTo(S, s, u, p.intent);
    return p;
  });
}
function resolveBooms(S: Game, strike: (u: Unit, e: Piece) => void, due?: Seat, walls = new Map<number, Piece>()) {
  const awake = S.units.filter((u) => u.auto && !isSick(u));
  if (!awake.length) return;
  const n = S.players.length, turn = (s: Seat) => (s - S.cur + n) % n;
  for (const u of awake.sort((a, b) => turn(a.owner) - turn(b.owner) || seatTileOrder(S, a.owner)(a, b))) {
    if (S.result) return;
    if (!S.units.includes(u)) continue;
    const c = contactsOf(S, u), wall = walls.get(u.id);
    if (u.near) { u.near = u.near.filter((id) => c.some((e) => e.id === id)); if (!u.near.length) delete u.near; }
    if (c.length ? u.owner === due || c.some((e) => !u.near?.includes(e.id)) : wall && S.foes.includes(wall as Foe)) strike(u, c[0] ?? wall);
  }
}
const boom = (S: Game) => (u: Unit, e: Piece) => {
  S.units.splice(S.units.indexOf(u), 1);
  hit(S, u.owner, e, AUTO_ATK, entName(u), u, 'boom');
};
export function boomTick(S: Game) { resolveBooms(S, boom(S)); }
export function holdBoom(S: Game, u: Unit) { const near = contactsOf(S, u).map((e) => e.id); if (near.length) u.near = near; }
export function wakeAuto(S: Game, s: Seat) {
  for (const u of S.units) if (u.auto && u.owner === s && isSick(u)) holdBoom(S, u);
}
export function keepCalm(S: Game, e: Piece) {
  delete e.near;
  for (const u of S.units) if (u.auto && hd(u, e) === 1) u.near = [...(u.near ?? []), e.id];
}
export interface AutoBoom { by: Seat; id: number; dmg: number }
export function planAuto(S: Game, s: Seat): { plans: AutoPlan[]; booms: AutoBoom[] } {
  if (!S.units.some((u) => u.auto && u.owner === s && !isSick(u))) return { plans: [], booms: [] };
  const T: Game = { ...S, cur: s, units: S.units.map((x) => ({ ...x })), builds: S.builds.map((x) => ({ ...x })), foes: S.foes.map((x) => ({ ...x })) };
  const hurt = (by: Seat, e: Piece, d: number) => {
    e.hp -= Math.max(0, d - firewallBlock(T, by, e));
    if (e.hp > 0 || e.kind === 'base') return;
    T.units = T.units.filter((x) => x !== e); T.builds = T.builds.filter((x) => x !== (e as Build)); T.foes = T.foes.filter((x) => x !== (e as Foe));
  };
  const plans = march(T, s).filter((p) => !!p), byId = new Map(plans.map((p) => [p.id, p])), booms: AutoBoom[] = [];
  for (const b of T.builds.filter((x) => BUILD[x.kind].watch && isArmed(x) && isEnemy(T, s, x.owner))) {
    for (const u of T.units.filter((x) => x.auto && x.owner === s && hd(x, b) === 1 && !b.near?.includes(x.id))) hurt(b.owner, u, TOWER_DMG);
  }
  resolveBooms(T, (u, e) => {
    const p = byId.get(u.id), at = { q: e.q, r: e.r, dmg: AUTO_ATK };
    T.units = T.units.filter((x) => x !== u);
    booms.push({ by: u.owner, id: e.id, dmg: AUTO_ATK });
    hurt(u.owner, e, AUTO_ATK);
    if (!p) return;
    p.boom = at;
    if (p.intent.type !== 'move') p.intent = { type: 'attack', ...at };
  }, s, wallsOf(plans));
  return { plans: plans.map(({ wall: _, ...p }) => p), booms };
}
const wallsOf = (plans: ReturnType<typeof planOne>[]) => new Map(plans.flatMap((p) => (p?.wall ? [[p.id, p.wall] as const] : [])));
export function autoPath(S: Game, u: Unit, plan: AutoPlan): { tiles: Pos[]; turns: number | null; reached: boolean; sure: boolean } {
  const rest: Game = { ...S, units: S.units.filter((x) => x !== u) }, tiles = [...plan.tiles], range = 1;
  let at: Pos = tiles[tiles.length - 1] ?? u;
  while (tiles.length < 100 && hd(at, plan.target) > range) {
    const step = roadStep(rest, at, plan.target, range, u.owner);
    if (!step) break;
    tiles.push(step); at = step;
  }
  return { tiles, turns: tiles.every((t) => isEmpty(rest, t)) ? Math.ceil(tiles.length / AUTO_STEPS) : null, reached: hd(at, plan.target) <= range, sure: plan.tiles.length > 0 };
}
export function autoTick(S: Game, s: Seat) {
  const plans = march(S, s);
  towerEnter(S);
  resolveBooms(S, boom(S), s, wallsOf(plans));
}
