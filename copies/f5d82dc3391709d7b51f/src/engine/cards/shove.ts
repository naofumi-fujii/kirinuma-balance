import { heroStep, hit, landed, log } from '../effects.ts';
import { touchRigs } from '../rigs.ts';
import { energyRule, STD_ENERGY } from '../energy.ts';
import type { EnergyRule } from '../energy.ts';
import { pieceAt, alive, isFixture, canMove, isEmpty, entName } from '../pieces.ts';
import { selActor, selFoe } from '../targets.ts';
import type { CardDef, Game, Seat, Pos, Piece } from '../types.ts';

const text = (R: EnergyRule) => `ランナーの隣の敵のユニットに${R.shove}ダメージ、まっすぐ1マス押し出す。動かないユニット（設備・ボットネット・ファイアウォールbot）と、先がふさがっているときは押さずに+${R.shoveBlocked}ダメージ。`;
export const shoveCard: CardDef = { name: '強制切断', en: 'Force Disconnect', cost: 1, type: '攻撃', text: text(STD_ENERGY), textOf: text, steps: [selActor(), selFoe(1, 0)], play: (S, s, a) => shove(S, s, a[0], pieceAt(S, a[1])!) };

function shove(S: Game, s: Seat, from: Pos, e: Piece) {
  const to = { q: e.q + (e.q - from.q), r: e.r + (e.r - from.r) };
  hit(S, s, e, energyRule(S).shove, null, from);
  if (!alive(S, e)) return;
  const pushable = !isFixture(e) && canMove(e);
  if (!pushable || !isEmpty(S, to)) { hit(S, s, e, energyRule(S).shoveBlocked, null, from); return; }
  e.q = to.q; e.r = to.r;
  log(S, s, `${entName(e)}を押し出した。`);
  touchRigs(S, e);
  landed(S, e);
  heroStep(S, e);
}
