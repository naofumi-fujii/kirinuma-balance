import { moveTo, hit } from '../effects.ts';
import { energyRule, STD_ENERGY } from '../energy.ts';
import type { EnergyRule } from '../energy.ts';
import { canMove, isLocked, pieceAt, unitAt } from '../pieces.ts';
import { selActor, selMove, selFoe } from '../targets.ts';
import type { CardDef } from '../types.ts';

const text = (R: EnergyRule) => `ランナーが1マス動き、その位置から隣の敵のユニットに${R.lunge}ダメージ。`;
export const lungeCard: CardDef = { name: '侵入して攻撃', en: 'Breach and Strike', cost: 1, type: '攻撃', text: text(STD_ENERGY), textOf: text, steps: [selActor((S, s, u) => canMove(u) && !isLocked(S, u)), selMove(0), selFoe(1, 1)], play: (S, s, a) => { const e = pieceAt(S, a[2]); moveTo(S, s, unitAt(S, a[0])!, a[1]); hit(S, s, e, energyRule(S).lunge, null, a[1]); } };
