import { C2_HP, WORM_ATK, C2_CPU, C2_DRAW, C2_PERIOD } from '../constants.ts';
import { FOE } from '../defs.ts';
import { build } from '../effects.ts';
import { gainText, STD_ENERGY } from '../energy.ts';
import type { EnergyRule } from '../energy.ts';
import { selBuildTile } from '../targets.ts';
import type { CardDef } from '../types.ts';

const text = (R: EnergyRule) => `ランナーの隣に設置する（耐久${C2_HP}・盤に1人1つまで）。次の自分の手番に1回目、その後は${C2_PERIOD}手番ごとに、隣の空いているマスすべてに自分のワーム（耐久${FOE.rat.hp}・${WORM_ATK}ダメージ）を生む。ワームは一番近い敵のコアサーバーへ自動で進み、自分と味方は攻撃しない。壊した敵は${gainText(R, C2_CPU, C2_DRAW)}。`;
export const c2Card: CardDef = { name: 'C2サーバー', en: 'C2 Server', cost: 2, costUntil: { rules: 63, cpu: 3 }, type: '設置', text: text(STD_ENERGY), textOf: text, steps: [selBuildTile('c2')], play: (S, s, a, c) => build(S, s, 'c2', a[0], c) };
