import { key, hd, seatTileOrder, seatView, modeOf, isOut, isEnemy, boardTiles, neighbors, radiusOf, neighborsFrom, same, aliveSeats } from './board.ts';
import { NEST_PERIOD, NEST_HP, NEST_FIRST } from './constants.ts';
import { FOE } from './defs.ts';
import { hit, log } from './effects.ts';
import { afterChange } from './game.ts';
import { baseOf, isEmpty, passable, wormHp } from './pieces.ts';
import { rand } from './rng.ts';
import { steadyWalk } from './rule-version.ts';
import { seatName } from './seats.ts';
import type { Game, Foe, Piece, Seat, Pos } from './types.ts';

export function replan(S: Game, f: Foe) {
  planSeekBase(S, f, new Set(S.foes.flatMap((x) => (x !== f && x.intent?.type === 'move' ? [key(x.intent)] : []))));
  staleIntent(f);
}
export function staleIntent(e: Piece) {
  const it = e.intent;
  if (it && ((it.type === 'attack' && hd(e, it) > FOE[e.kind].range!) || (it.type === 'move' && (e.stuck || hd(e, it) !== 1)))) e.intent = { type: 'rest' };
}

export function planAll(S: Game) {
  const reserved = new Set<string>();
  for (const f of [...S.foes].sort(seatTileOrder(S, S.cur))) {
    if (FOE[f.kind].nest) { planNest(S, f); continue; }
    planSeekBase(S, f, reserved);
  }
}
function nestTarget(S: Game, f: Foe): Seat {
  const { seat } = seatView(modeOf(S), f.firstTarget!), order = S.players.map((_, x) => seat(x)).filter((x) => !isOut(S, x));
  return order[f.spawnIdx! % order.length];
}
export const nestWorms = (S: Pick<Game, 'noWorms'>): boolean => !S.noWorms;
export function planNest(S: Game, f: Foe) {
  if (!nestWorms(S)) { f.intent = null; return; }
  const target = nestTarget(S, f);
  f.intent = { type: 'nest', timer: f.timer!, kind: 'rat', target, tile: f.timer === 1 ? freeNeighbor(S, f, target) : null };
}
export function wormPrey(S: Game, f: Foe): Piece[] {
  return f.owner === null ? [...S.units, ...S.builds] : [...S.units, ...S.builds, ...S.foes].filter((a) => isEnemy(S, f.owner!, a.owner));
}
function planSeekBase(S: Game, f: Foe, reserved: Set<string>) {
  const d = FOE[f.kind], b = baseOf(S, f.target!), range = d.range!, atk = d.atk!;
  if (hd(f, b) <= range) { f.intent = { type: 'attack', q: b.q, r: b.r, dmg: atk }; return; }
  const step = stepToward(S, f, b, range, reserved, f.target!);
  if (step) { reserved.add(key(step)); f.intent = { type: 'move', q: step.q, r: step.r }; return; }
  const order = seatTileOrder(S, f.target!), ahead = roadAhead(S, f, b, range, f.target!);
  const blocker = wormPrey(S, f).filter((a) => (ahead ? ahead.some((t) => same(t, a)) : hd(a, f) <= range)).sort((x, y) => hd(x, b) - hd(y, b) || order(x, y))[0];
  f.intent = blocker ? { type: 'attack', q: blocker.q, r: blocker.r, dmg: atk } : { type: 'rest' };
}
function stepsTo(S: Game, tgt: Pos, range: number, open: (t: Pos) => boolean): Record<string, number> {
  const dist: Record<string, number> = {}; let q: Pos[] = [];
  boardTiles(S).filter((t) => open(t) && hd(t, tgt) <= range).forEach((t) => { dist[key(t)] = 0; q.push(t); });
  while (q.length) {
    const nq: Pos[] = [];
    for (const p of q) for (const t of neighbors(p, radiusOf(S))) {
      const k = key(t);
      if (k in dist || !open(t)) continue;
      dist[k] = dist[key(p)] + 1; nq.push(t);
    }
    q = nq;
  }
  return dist;
}
export function roadAhead(S: Game, f: Pos, tgt: Pos, range: number, s: Seat): Pos[] | null {
  if (!steadyWalk(S)) return null;
  const still = new Set([...S.builds, ...S.foes.filter((x) => FOE[x.kind].nest)].map(key));
  const dist = stepsTo(S, tgt, range, (t) => passable(S, t) && !still.has(key(t))), cur = dist[key(f)];
  return cur === undefined ? null : neighborsFrom(S, f, s).filter((t) => dist[key(t)] < cur);
}
export function stepToward(S: Game, f: Pos, tgt: Pos, range: number, reserved: Set<string>, s: Seat): Pos | null {
  const taken = new Set([...S.units, ...S.builds, ...S.foes].map(key));
  const free = (t: Pos) => passable(S, t) && !taken.has(key(t)) && !reserved.has(key(t));
  const ahead = roadAhead(S, f, tgt, range, s);
  if (ahead) return ahead.find(free) ?? null;
  if (!steadyWalk(S)) {
    const dist = stepsTo(S, tgt, range, free);
    let best: Pos | null = null, bv = 99;
    for (const t of neighborsFrom(S, f, s)) { const k = key(t); if (k in dist && dist[k] < bv) { bv = dist[k]; best = t; } }
    if (best) return best;
  }
  const cur = hd(f, tgt);
  return neighborsFrom(S, f, s).find((t) => free(t) && hd(t, tgt) < cur) || null;
}
export function roadStep(S: Game, at: Pos, tgt: Pos, range: number, s: Seat): Pos | null {
  return stepToward(S, at, tgt, range, new Set(), s) ?? roadAhead(S, at, tgt, range, s)?.[0] ?? null;
}
export function wormPath(S: Game, f: Foe): { tiles: Pos[]; turns: number | null; reached: boolean; sure: boolean } {
  const b = baseOf(S, f.target!), range = FOE[f.kind].range!, it = f.intent, tiles: Pos[] = [];
  if (hd(f, b) <= range) return { tiles, turns: 0, reached: true, sure: it?.type === 'attack' && same(it, b) };
  const rest: Game = { ...S, foes: S.foes.filter((x) => x !== f) };
  const sure = it?.type === 'move' && isEmpty(S, it);
  if (sure) tiles.push({ q: it.q, r: it.r });
  let at: Pos = sure ? tiles[0] : f;
  while (hd(at, b) > range) {
    const step = roadStep(rest, at, b, range, f.target!);
    if (!step) break;
    tiles.push(step); at = step;
  }
  return { tiles, turns: tiles.every((t) => isEmpty(rest, t)) ? tiles.length + (sure ? 0 : 1) : null, reached: hd(at, b) <= range, sure };
}
export function freeNeighbor(S: Game, p: Pos, s: Seat) {
  const toward = baseOf(S, s);
  const c = neighborsFrom(S, p, s).filter((t) => isEmpty(S, t)).sort((a, b) => hd(a, toward) - hd(b, toward));
  return c[0] || null;
}
export function neutralPhase(S: Game) {
  for (const f of [...S.foes].sort(seatTileOrder(S, S.cur))) {
    if (!S.foes.includes(f)) continue;
    const d = FOE[f.kind], it = f.intent;
    if (!it) continue;
    if (it.type === 'attack') {
      const t = wormPrey(S, f).find((a) => same(a, it));
      if (t && hd(f, it) <= d.range!) hit(S, f.owner, t, it.dmg, d.name, f, 'auto');
      else log(S, null, `${d.name}の攻撃は外れた。`);
    } else if (it.type === 'move') {
      if (isEmpty(S, it) && hd(f, it) === 1) { f.q = it.q; f.r = it.r; }
    } else if (it.type === 'nest') {
      f.timer!--;
      if (f.timer! <= 0) {
        const t = it.tile && isEmpty(S, it.tile) ? it.tile : freeNeighbor(S, f, it.target);
        if (t) {
          S.foes.push({ id: S.uid++, owner: null, kind: 'rat', q: t.q, r: t.r, hp: wormHp(S), maxHp: wormHp(S), target: it.target, intent: null });
          log(S, null, `ボットネットからワームが生まれ、${seatName(S, it.target)}のコアサーバーへ向かう。`);
        }
        f.timer = NEST_PERIOD; f.spawnIdx!++;
      }
    }
    if (S.result) return;
  }
  respawnTick(S);
  afterChange(S);
  planAll(S);
}
function respawnTick(S: Game) {
  const R = S.respawns;
  if (!R) return;
  for (let i = R.length - 1; i >= 0; i--) if (--R[i].timer <= 0) { R.splice(i, 1); respawnNest(S); }
}
function respawnNest(S: Game) {
  const bases = aliveSeats(S).map((s) => baseOf(S, s));
  const spread = (t: Pos) => { const d = bases.map((b) => hd(t, b)); return Math.max(...d) - Math.min(...d); };
  const free = boardTiles(S).filter((t) => isEmpty(S, t) && !S.terrain[key(t)] && bases.every((b) => hd(t, b) > 2));
  if (!free.length) return;
  const best = Math.min(...free.map(spread));
  const c = free.filter((t) => spread(t) === best).sort(seatTileOrder(S, S.cur));
  const t = c[Math.floor(rand(S) * c.length)];
  S.foes.push({ id: S.uid++, owner: null, kind: 'nest', q: t.q, r: t.r, hp: NEST_HP, maxHp: NEST_HP, timer: NEST_FIRST, spawnIdx: 0, firstTarget: S.cur, intent: null });
  log(S, null, 'ボットネットが別の場所に湧き直した。');
}
