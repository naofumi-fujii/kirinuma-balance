import { autoTargets, autoDmg } from './auto-attack.ts';
import { planAuto } from './auto-bots.ts';
import type { AutoPlan } from './auto-bots.ts';
import { allied, hd, key, seatTileOrder, same } from './board.ts';
import { turnsToWork } from './builds.ts';
import { INTRUDE_DMG, TIMEBOMB_DMG } from './constants.ts';
import { BUILD } from './defs.ts';
import { blastTargets, firewallBlock } from './effects.ts';
import { wormPrey } from './foes.ts';
import { canIntrude, isSick, pieceAt } from './pieces.ts';
import type { Build, Game, Piece, Seat, Unit } from './types.ts';

function damageForecast(S: Game) {
  const dmg: Record<string, number> = {}, taken = new Map<number, number>();
  const standing = (e: Piece) => e.hp > (taken.get(e.id) ?? 0);
  const strike = (by: Seat | null, e: Piece, d: number) => {
    const n = Math.max(0, d - firewallBlock({ ...S, units: S.units.filter(standing) }, by, e));
    dmg[key(e)] = (dmg[key(e)] ?? 0) + n;
    taken.set(e.id, (taken.get(e.id) ?? 0) + n);
  };
  const after = (): Game => {
    const left = <T extends Piece>(xs: T[]) => xs.filter((e) => e.kind === 'base' || standing(e)).map((e) => ({ ...e, hp: e.hp - (taken.get(e.id) ?? 0) }));
    return { ...S, units: left(S.units), builds: left(S.builds), foes: left(S.foes) };
  };
  return { dmg, standing, strike, after };
}
export function autoForecast(S: Game, a: Piece): Record<string, number> {
  const f = damageForecast(S);
  for (const e of autoTargets(S, a)) if (autoDmg(S, a, e)) f.strike(a.owner, e, autoDmg(S, a, e));
  return f.dmg;
}
function ticksForecast(S: Game, s: Seat) {
  const f = damageForecast(S), mine = (e: Piece) => e.owner === s;
  const autos: Piece[] = [
    ...S.builds.filter((b) => mine(b) && BUILD[b.kind].watch), ...S.builds.filter((b) => mine(b) && BUILD[b.kind].aura),
    ...S.units.filter((u) => mine(u) && !isSick(u)),
  ];
  for (const a of autos) for (const e of autoTargets(S, a)) if (autoDmg(S, a, e)) f.strike(a.owner, e, autoDmg(S, a, e));
  return f;
}
export function autoPlans(S: Game): Map<number, AutoPlan> {
  const seats = new Set(S.units.filter((u) => u.auto).map((u) => u.owner));
  return new Map([...seats].flatMap((s) => planAuto(ticksForecast(S, s).after(), s).plans.map((p) => [p.id, p] as const)));
}
export function intrudersOf(S: Game, b: Build): { bots: Unit[]; dmg: number } {
  const bots = S.units.filter((u) => canIntrude(u) && hd(u, b) === 1 && !allied(S, u.owner, b.owner) && (u.owner !== S.cur || isSick(u)));
  return { bots, dmg: bots.reduce((n, u) => n + Math.max(0, INTRUDE_DMG - firewallBlock(S, u.owner, b)), 0) };
}
export function blastForecast(S: Game): Record<string, number> {
  const f = damageForecast(S);
  for (const b of S.result ? [] : S.builds) if (BUILD[b.kind].blasts && turnsToWork(S, b) === 1) for (const e of blastTargets(S, b)) f.strike(b.owner, e, TIMEBOMB_DMG);
  return f.dmg;
}
export function turnEndForecast(S: Game): Record<string, number> {
  const f = ticksForecast(S, S.cur);
  const pieces = [...S.units, ...S.builds, ...S.foes];
  for (const { by, id, dmg } of S.units.some((u) => u.auto && u.owner === S.cur) ? planAuto(f.after(), S.cur).booms : []) f.strike(by, pieces.find((x) => x.id === id)!, dmg);
  for (const w of [...S.foes].sort(seatTileOrder(S, S.cur))) {
    const it = w.intent;
    if (it?.type !== 'attack' || !f.standing(w)) continue;
    const e = wormPrey(S, w).find((x) => same(x, it));
    if (e) f.strike(w.owner, e, it.dmg); else if (w.owner === null || !pieceAt(S, it)) f.dmg[key(it)] = (f.dmg[key(it)] ?? 0) + it.dmg;
  }
  return f.dmg;
}
