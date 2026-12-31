import { opponentsOf, hd, neighborsFrom, seatTileOrder } from './board.ts';
import { BUILD } from './defs.ts';
import { holdBoom } from './auto-bots.ts';
import { blowUp, log, newUnit, ownerLabel } from './effects.ts';
import { replan } from './foes.ts';
import { baseOf, isEmpty, entName, spawnEvery, wormHp } from './pieces.ts';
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
export const boostersOf = (S: Pick<Game, 'builds'>, b: Build): Build[] => S.builds.filter((x) => BUILD[x.kind].boosts && x.owner === b.owner && hd(x, b) === 1);
export const spawnPace = (S: Pick<Game, 'builds'>, b: Build): number => 1 + boostersOf(S, b).length;
export const turnsToWork = (S: Pick<Game, 'builds'>, b: Build, from = spawnIn(b)): number => Math.max(1, Math.ceil(from / spawnPace(S, b)));
export function balancerTick(S: Game, s: Seat) {
  const sped = S.builds.filter((b) => b.owner === s && b.spawn !== undefined && boostersOf(S, b).length);
  for (const b of sped) b.spawn = spawnIn(b) - boostersOf(S, b).length;
  if (sped.length) log(S, s, `ロードバランサーが、隣の${sped.map(entName).join('・')}の数をもう1つ進めた。`);
}
function dueTiles(S: Game, b: Build): Pos[] | null {
  b.spawn = spawnIn(b) - 1;
  if (b.spawn > 0) return null;
  const tiles = spawnTiles(S, b);
  b.spawn = tiles.length ? spawnEvery(S, b.kind) : 1;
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
