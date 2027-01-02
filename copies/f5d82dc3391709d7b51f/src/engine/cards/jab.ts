import { JAB_RANGE } from '../constants.ts';
import { hit } from '../effects.ts';
import { energyRule, STD_ENERGY } from '../energy.ts';
import type { EnergyRule } from '../energy.ts';
import { pieceAt } from '../pieces.ts';
import { jabReaches } from '../rule-version.ts';
import { selActor, selFoe } from '../targets.ts';
import type { CardDef } from '../types.ts';

const text = (R: EnergyRule) => `ランナーが、${JAB_RANGE}マス以内の敵のユニット1つに${R.jab}ダメージ。`;
export const jabCard: CardDef = { name: 'パケット攻撃', en: 'Packet Attack', cost: 1, type: '攻撃', text: text(STD_ENERGY), textOf: text, steps: [selActor(), selFoe((S) => (jabReaches(S) ? JAB_RANGE : 1), 0)], play: (S, s, a) => hit(S, s, pieceAt(S, a[1]), energyRule(S).jab, null, a[0]) };
