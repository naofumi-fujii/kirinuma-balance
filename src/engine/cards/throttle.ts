import { isEnemy } from '../board.ts';
import { log, ownerLabel } from '../effects.ts';
import { canSteer, entName, unitAt } from '../pieces.ts';
import { tile } from '../targets.ts';
import type { CardDef, Game, Seat, Unit } from '../types.ts';

export const throttleCard: CardDef = { name: 'レート制限', en: 'Rate Limit', cost: 1, type: '支援', text: '敵のランナー1体（盤のどこにいてもよい）は、その持ち主の次の手番、敵を倒しても「オーバークロック」でも、もう1回動けない。', steps: [(S, s) => S.units.filter((u) => isEnemy(S, s, u.owner) && canSteer(u) && !u.throttled).map(tile)], play: (S, s, a) => throttle(S, s, unitAt(S, a[0])!) };

function throttle(S: Game, s: Seat, u: Unit) {
  u.throttled = true;
  log(S, s, `${ownerLabel(S, u, s)}${entName(u)}は、次の手番、敵を倒してももう1回動けない。`);
}
