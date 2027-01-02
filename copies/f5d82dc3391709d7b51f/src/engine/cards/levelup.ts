import { GUARD_MAX_LV, LEVELUP_HP, LEVELUP_DMG } from '../constants.ts';
import { UNIT } from '../defs.ts';
import { hit, log, raiseLevel } from '../effects.ts';
import { unitLv, unitAt, enemiesNear, canSteer, entName } from '../pieces.ts';
import { topLevels } from '../rule-version.ts';
import { selUnit } from '../targets.ts';
import type { CardDef, Game, Seat, Unit } from '../types.ts';

export const levelupCard: CardDef = { name: 'ランナーのレベルを上げる', en: 'Upgrade Runner', cost: 3, type: '支援', text: `自分のランナーを1レベル上げて耐久の上限を${LEVELUP_HP}増やし（Lv${GUARD_MAX_LV}まで）、耐久を全回復し、隣の敵のユニットすべてに${LEVELUP_DMG}ダメージ。動いたときの攻撃（隣の敵のユニットすべてに、レベルの数だけダメージ）も強くなる。`, steps: [selUnit((S, s, u) => !!UNIT[u.kind].leveled && canSteer(u) && (unitLv(u) < GUARD_MAX_LV || topLevels(S)))], play: (S, s, a) => levelUp(S, s, unitAt(S, a[0])!) };

function levelUp(S: Game, s: Seat, u: Unit) {
  if (unitLv(u) < GUARD_MAX_LV) raiseLevel(S, u);
  else {
    log(S, s, `${entName(u)}が${u.maxHp - u.hp}回復。`);
    u.hp = u.maxHp;
  }
  enemiesNear(S, s, u, 1).forEach((e) => hit(S, s, e, LEVELUP_DMG, null, u));
}
