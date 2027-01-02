import { autoTargets, autoDmg } from './auto-attack.ts';
import { planAuto } from './auto-bots.ts';
import type { AutoPlan } from './auto-bots.ts';
import { allied, hd, key, seatTileOrder, same } from './board.ts';
import { ransomPlan, turnsToWork } from './builds.ts';
import type { RansomHit } from './builds.ts';
import { INTRUDE_DMG } from './constants.ts';
import { BUILD } from './defs.ts';
import { blastTargets, damageTo, fallCost } from './effects.ts';
import { wormPrey } from './foes.ts';
import { turnLimitOf } from './limits.ts';
import { baseOf, blastPower, canIntrude, entName, isSick, pieceAt } from './pieces.ts';
import { nextSeat } from './seats.ts';
import type { Build, BuildKind, Game, Piece, Pos, Seat, Unit } from './types.ts';

function damageForecast(S: Game) {
  const dmg: Record<string, number> = {}, taken = new Map<number, number>();
  const standing = (e: Piece) => e.hp > (taken.get(e.id) ?? 0);
  const add = (e: Piece, n: number) => {
    dmg[key(e)] = (dmg[key(e)] ?? 0) + n;
    taken.set(e.id, (taken.get(e.id) ?? 0) + n);
  };
  const strike = (e: Piece, d: number) => {
    const up = standing(e), now = (): Game => ({ ...S, units: S.units.filter(standing), builds: S.builds.filter((b) => b.kind === 'base' || standing(b)) });
    add(e, damageTo(now(), e, d));
    const cost = up && !standing(e) ? fallCost(now(), e) : 0;
    if (cost) add(baseOf(S, e.owner!), cost);
  };
  const after = (): Game => {
    const left = <T extends Piece>(xs: T[]) => xs.filter((e) => e.kind === 'base' || standing(e)).map((e) => ({ ...e, hp: e.hp - (taken.get(e.id) ?? 0) }));
    return { ...S, units: left(S.units), builds: left(S.builds), foes: left(S.foes) };
  };
  return { dmg, standing, strike, after };
}
export function autoForecast(S: Game, a: Piece): Record<string, number> {
  const f = damageForecast(S);
  for (const e of autoTargets(S, a)) if (autoDmg(S, a, e)) f.strike(e, autoDmg(S, a, e));
  return f.dmg;
}
function ticksForecast(S: Game, s: Seat) {
  const f = damageForecast(S), mine = (e: Piece) => e.owner === s;
  const autos: Piece[] = [
    ...S.builds.filter((b) => mine(b) && BUILD[b.kind].watch), ...S.builds.filter((b) => mine(b) && BUILD[b.kind].aura),
    ...S.units.filter((u) => mine(u) && !isSick(u)),
  ];
  for (const a of autos) for (const e of autoTargets(S, a)) if (autoDmg(S, a, e)) f.strike(e, autoDmg(S, a, e));
  return f;
}
export function autoPlans(S: Game): Map<number, AutoPlan> {
  const seats = new Set(S.units.filter((u) => u.auto).map((u) => u.owner));
  return new Map([...seats].flatMap((s) => planAuto(ticksForecast(S, s).after(), s).plans.map((p) => [p.id, p] as const)));
}
export function intrudersOf(S: Game, b: Build): { bots: Unit[]; dmg: number } {
  const bots = S.units.filter((u) => canIntrude(u) && hd(u, b) === 1 && !allied(S, u.owner, b.owner) && (u.owner !== S.cur || isSick(u)));
  return { bots, dmg: bots.reduce((n) => n + damageTo(S, b, INTRUDE_DMG), 0) };
}
function dueBombs(S: Game): Build[] {
  const due = S.result ? [] : S.builds.filter((b) => BUILD[b.kind].blasts && turnsToWork(S, b) === 1), seats = S.players.length, wait = (b: Build) => (b.owner - S.cur - 1 + seats) % seats;
  return due.sort((a, b) => wait(a) - wait(b));
}
export function dueBombsAt(S: Game, p: Pos): Build[] {
  const core = S.builds.find((b) => b.kind === 'base' && same(b, p));
  return dueBombs(S).filter((b) => blastTargets(S, b).some((e) => same(e, p) || (core && e.owner === core.owner && fallCost(S, e) > 0)));
}
export const dueBombNames = (S: Game, p: Pos): string => [...new Set(dueBombsAt(S, p).map(entName))].join('・');
export function blastForecast(S: Game): Record<string, number> {
  const f = damageForecast(S);
  for (const b of dueBombs(S)) if (f.standing(b)) for (const e of blastTargets(S, b)) f.strike(e, blastPower(S, b.kind));
  return f.dmg;
}
export const bombAt = (s: Seat, kind: BuildKind, t: Pos): Build => ({ id: 0, owner: s, kind, q: t.q, r: t.r, hp: 1, maxHp: 1 });
export const placedBlast = (S: Game, s: Seat, kind: BuildKind, t: Pos): Record<string, number> => bombBlast(S, bombAt(s, kind, t));
export function bombBlast(S: Game, b: Build): Record<string, number> {
  const f = damageForecast(S);
  for (const e of blastTargets(S, b)) f.strike(e, blastPower(S, b.kind));
  return f.dmg;
}
const hasNext = (S: Game): boolean => { const limit = turnLimitOf(S); return !S.result && (limit === null || S.turn < limit); };
export const ransomNext = (S: Game): RansomHit[] => (hasNext(S) ? ransomPlan(S, nextSeat(S, S.cur)) : []);
export interface TurnEnd { dmg: Record<string, number>; ransom: RansomHit[] }
export const turnEndForecast = (S: Game): Record<string, number> => turnEnd(S).dmg;
export function turnEnd(S: Game): TurnEnd {
  const f = ticksForecast(S, S.cur);
  const pieces = [...S.units, ...S.builds, ...S.foes];
  for (const { id, dmg } of S.units.some((u) => u.auto && u.owner === S.cur) ? planAuto(f.after(), S.cur).booms : []) f.strike(pieces.find((x) => x.id === id)!, dmg);
  for (const w of [...S.foes].sort(seatTileOrder(S, S.cur))) {
    const it = w.intent;
    if (it?.type !== 'attack' || !f.standing(w)) continue;
    const e = wormPrey(S, w).find((x) => same(x, it));
    if (e) f.strike(e, it.dmg); else if (w.owner === null || !pieceAt(S, it)) f.dmg[key(it)] = (f.dmg[key(it)] ?? 0) + it.dmg;
  }
  const ransom = ransomNext(f.after());
  for (const { e, dmg } of ransom) f.dmg[key(e)] = (f.dmg[key(e)] ?? 0) + dmg;
  return { dmg: f.dmg, ransom };
}
