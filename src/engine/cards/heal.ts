import { allied } from '../board.ts';
import { log, ownerLabel } from '../effects.ts';
import { energyRule, STD_ENERGY } from '../energy.ts';
import type { EnergyRule } from '../energy.ts';
import { pieceAt, entName } from '../pieces.ts';
import { bootsReady, locksStay } from '../rule-version.ts';
import { stealable, tile } from '../targets.ts';
import type { CardDef, Game, Seat, Piece } from '../types.ts';

const text = (R: EnergyRule) => `自分のランナー・bot・設備（コアサーバーも）の耐久を${R.heal}回復し、次に奪われるのを1回防ぐ。チーム戦では、味方のものも選べる。`;
export const healCard: CardDef = { name: 'パッチ適用', en: 'Apply Patch', cost: 1, type: '支援', text: text(STD_ENERGY), textOf: text, steps: [selHealable], play: (S, s, a) => healEnt(S, s, pieceAt(S, a[0])!, energyRule(S).heal) };

function selHealable(S: Game, s: Seat) {
  const useful = (e: Piece) => e.hp < e.maxHp || (locksStay(S) ? stealable(S, e) && e.safe === undefined : bootsReady(S));
  return [...S.units, ...S.builds].filter((e) => allied(S, s, e.owner) && useful(e)).map(tile);
}
function healEnt(S: Game, s: Seat, e: Piece, n: number) {
  const name = `${e.owner === s ? '' : ownerLabel(S, e, s)}${entName(e)}`;
  if (!bootsReady(S)) { e.hp = Math.min(e.maxHp, e.hp + n); log(S, s, `${name}が${n}回復。`); return; }
  const got = Math.min(n, e.maxHp - e.hp);
  e.hp += got;
  if (!locksStay(S)) { e.safe = s; log(S, s, `${name}が${got}回復。次の手番の始めまで奪われない。`); return; }
  const locks = stealable(S, e);
  if (locks) e.safe = s;
  log(S, s, `${name}が${got}回復。${locks ? '次に奪われるのを1回防ぐ。' : ''}`);
}
