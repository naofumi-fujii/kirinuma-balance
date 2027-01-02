import { aliveSeats, allied, opponentsOf, hd, neighborsFrom, seatTileOrder } from './board.ts';
import { BALANCER_PERIOD, BALANCER_RANGE } from './constants.ts';
import { BUILD } from './defs.ts';
import { holdBoom } from './auto-bots.ts';
import { blowUp, dmgCap, log, newUnit, ownerLabel, ransom } from './effects.ts';
import { replan } from './foes.ts';
import { alive, baseOf, drainOf, isEmpty, entName, spawnEvery, wormHp } from './pieces.ts';
import { drainsLead, evenBalancer, farBalancer } from './rule-version.ts';
import { seatName } from './seats.ts';
import type { Game, Seat, Pos, Build, Foe, Unit } from './types.ts';

export function nearestEnemyBase(S: Game, s: Seat, from: Pos): Build {
  const opps = opponentsOf(S, s);
  return (opps.length ? opps : S.players.map((_, x) => x).filter((x) => x !== s)).map((x) => baseOf(S, x)).sort((x, y) => hd(from, x) - hd(from, y))[0];
}
export function spawnTiles(S: Game, b: Build): Pos[] {
  return neighborsFrom(S, b, b.owner).filter((p) => isEmpty(S, p));
}
export const spawnIn = (b: Build) => b.spawn ?? 1;
export const balancerRange = (S: Pick<Game, 'rules'>): number => (farBalancer(S) ? BALANCER_RANGE : 1);
export const balancerArea = (S: Pick<Game, 'rules'>): string => (farBalancer(S) ? `${BALANCER_RANGE}マス以内` : '隣');
export const balancerReaches = (S: Pick<Game, 'rules'>, from: Pos, to: Pos): boolean => { const d = hd(from, to); return d > 0 && d <= balancerRange(S); };
export const boostersOf = (S: Pick<Game, 'builds' | 'rules'>, b: Build): Build[] => S.builds.filter((x) => BUILD[x.kind].boosts && x.owner === b.owner && balancerReaches(S, x, b));
export const spawnPace = (S: Pick<Game, 'builds' | 'rules'>, b: Build): number => (evenBalancer(S) ? 1 : 1 + boostersOf(S, b).length);
export const turnsToWork = (S: Pick<Game, 'builds' | 'rules'>, b: Build): number => Math.max(1, Math.ceil(spawnIn(b) / spawnPace(S, b)));
export const workEvery = (S: Pick<Game, 'builds' | 'rules'>, b: Build): number => (evenBalancer(S) ? (boostersOf(S, b).length ? BALANCER_PERIOD : spawnEvery(S, b.kind)) : Math.ceil(spawnEvery(S, b.kind) / spawnPace(S, b)));
export function joinBalancer(S: Game, e: Build) {
  if (!evenBalancer(S)) return;
  const near = (BUILD[e.kind].boosts ? S.builds.filter((b) => b.owner === e.owner && balancerReaches(S, e, b)) : boostersOf(S, e).length ? [e] : []).filter((b) => b.spawn !== undefined);
  for (const b of near) b.spawn = 1;
  if (near.length) log(S, e.owner, `ロードバランサーにつながった${near.map(entName).join('・')}は、次の手番に働く。`);
}
export interface RansomHit { b: Build; e: Build; dmg: number }
export function ransomPlan(S: Game, s: Seat): RansomHit[] {
  const sources = S.builds.filter((b) => drainOf(S, b)), out: RansomHit[] = [];
  if (!sources.length || S.result) return out;
  const hp = new Map(aliveSeats(S).map((x) => [x, baseOf(S, x).hp] as const).filter(([, n]) => n > 0));
  if (hp.size < (S.survival ? 2 : S.players.length)) return out;
  for (const b of sources) {
    if (!hp.has(b.owner)) continue;
    const top = Math.max(...hp.values()), side = (x: Seat) => Number(!allied(S, b.owner, x));
    const targets = [...hp.keys()].filter((x) => (drainsLead(S) ? hp.get(x) === top : x === s)).sort((x, y) => side(x) - side(y));
    for (const x of targets) {
      const e = baseOf(S, x), dmg = Math.min(drainOf(S, b), dmgCap(S, e)), left = hp.get(x)! - dmg;
      out.push({ b, e, dmg });
      if (left > 0) { hp.set(x, left); continue; }
      hp.delete(x);
      if (!S.survival || hp.size === 1) return out;
    }
  }
  return out;
}
export function ransomTick(S: Game, s: Seat) {
  for (const { b, e, dmg } of ransomPlan(S, s)) ransom(S, b, e, dmg);
}
export function balancerTick(S: Game, s: Seat) {
  if (evenBalancer(S)) return;
  const sped = S.builds.filter((b) => b.owner === s && b.spawn !== undefined && boostersOf(S, b).length);
  for (const b of sped) b.spawn = spawnIn(b) - boostersOf(S, b).length;
  if (sped.length) log(S, s, `ロードバランサーが、隣の${sped.map(entName).join('・')}の数をもう1つ進めた。`);
}
function dueTiles(S: Game, b: Build): Pos[] | null {
  b.spawn = spawnIn(b) - 1;
  if (b.spawn > 0) return null;
  const tiles = spawnTiles(S, b);
  b.spawn = !tiles.length ? 1 : evenBalancer(S) ? workEvery(S, b) : spawnEvery(S, b.kind);
  return tiles;
}
export function factoryTick(S: Game, s: Seat) {
  for (const b of S.builds.filter((x) => x.owner === s && BUILD[x.kind].makes && !x.off)) {
    const tiles = dueTiles(S, b);
    if (!tiles) continue;
    if (!tiles.length) { log(S, s, 'ボットファクトリーの隣に空きマスが無く、自爆botを出せなかった。'); continue; }
    for (const t of tiles) { const u: Unit = { ...newUnit(S, s, 'guard', t), auto: true, fresh: true }; S.units.push(u); holdBoom(S, u); }
    log(S, s, `ボットファクトリーが自爆botを${tiles.length}体出した。`);
  }
}
export function timebombTick(S: Game, s: Seat) {
  for (const b of S.builds.filter((x) => x.owner === s && BUILD[x.kind].blasts)) {
    if (!alive(S, b)) continue;
    b.spawn = spawnIn(b) - 1;
    if (b.spawn <= 0) blowUp(S, b);
    if (S.result) return;
  }
}
export const c2Target = (S: Game, b: Build): Seat => nearestEnemyBase(S, b.owner, b).owner;
export function c2Tick(S: Game, s: Seat) {
  const born: Foe[] = [];
  for (const b of S.builds.filter((x) => x.owner === s && BUILD[x.kind].worms && !x.off)) {
    const tiles = dueTiles(S, b), target = c2Target(S, b);
    if (!tiles) continue;
    if (!tiles.length) { log(S, s, 'C2サーバーの隣に空きマスが無く、ワームを生めなかった。'); continue; }
    for (const t of tiles) born.push({ id: S.uid++, owner: s, kind: 'rat', q: t.q, r: t.r, hp: wormHp(S), maxHp: wormHp(S), target, intent: null });
    S.foes.push(...born.slice(-tiles.length));
    log(S, s, `C2サーバーからワームが${tiles.length}体生まれ、${seatName(S, target)}のコアサーバーへ向かう。`);
  }
  const far = (f: Foe) => hd(f, baseOf(S, f.target!)), order = seatTileOrder(S, s);
  for (const f of born.sort((x, y) => far(x) - far(y) || order(x, y))) replan(S, f);
}
export function rebootTick(S: Game, s: Seat) {
  for (const b of S.builds) {
    if (b.owner !== s || !b.off || --b.off > 0) continue;
    delete b.off;
    log(S, null, `${ownerLabel(S, b, null)}${entName(b)}が再起動した。`);
  }
}
