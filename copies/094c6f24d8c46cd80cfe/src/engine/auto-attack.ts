import { hd, allied } from './board.ts';
import { INTRUDE_DMG, TOWER_DMG } from './constants.ts';
import { BUILD, UNIT } from './defs.ts';
import { hit } from './effects.ts';
import { canIntrude, entName, unitAura, isArmed, isSick, unitLv } from './pieces.ts';
import type { Piece, Game, Build, Seat, FxCard } from './types.ts';

export function autoDmg(S: Pick<Game, 'rules'>, a: Piece, e?: Piece) {
  if (e?.kind === 'base' && canIntrude(a)) return INTRUDE_DMG;
  if (BUILD[a.kind]) return !isArmed(a) ? 0 : BUILD[a.kind].watch ? TOWER_DMG : BUILD[a.kind].aura || 0;
  return UNIT[a.kind] ? unitAura(S, a) : 0;
}
export function autoTargets(S: Game, a: Piece): Piece[] {
  return [...S.units, ...S.builds, ...S.foes].filter((e) => hd(e, a) === 1 && !allied(S, a.owner, e.owner));
}
function towerHit(S: Game, b: Build, e: Piece, card: FxCard) { hit(S, b.owner, e, TOWER_DMG, BUILD.tower.name, b, card); }
export function towerEnter(S: Game) {
  for (const b of S.builds.filter((x) => BUILD[x.kind].watch)) {
    if (!S.builds.includes(b)) continue;
    if (isArmed(b)) for (const e of autoTargets(S, b)) if (!b.near!.includes(e.id)) towerHit(S, b, e, 'idsNear');
    if (S.result) return;
    if (S.builds.includes(b)) b.near = autoTargets(S, b).map((e) => e.id);
  }
}
export function towerTick(S: Game, s: Seat) {
  for (const b of S.builds.filter((x) => x.owner === s && BUILD[x.kind].watch && isArmed(x))) {
    if (!S.builds.includes(b)) continue;
    for (const e of autoTargets(S, b)) towerHit(S, b, e, 'ids');
    if (S.result) return;
  }
}
export function coreTick(S: Game, s: Seat) {
  for (const b of S.builds.filter((x) => x.owner === s && BUILD[x.kind].aura)) {
    for (const e of autoTargets(S, b)) hit(S, s, e, BUILD[b.kind].aura!, BUILD[b.kind].name, b, 'aura');
    if (S.result) return;
  }
}
export function guardTick(S: Game, s: Seat) {
  for (const u of S.units.filter((x) => x.owner === s && unitLv(x) && !isSick(x))) {
    if (!S.units.includes(u)) continue;
    const lv = unitLv(u);
    for (const { e, d } of autoTargets(S, u).map((x) => ({ e: x, d: autoDmg(S, u, x) }))) {
      if (!d) continue;
      if (e.kind === 'base' && canIntrude(u)) hit(S, s, e, d, `取り付いた${entName(u)}`, u, 'intrude');
      else hit(S, s, e, d, `Lv${lv}の${entName(u)}`, u, 'aura');
    }
    if (S.result) return;
  }
}
