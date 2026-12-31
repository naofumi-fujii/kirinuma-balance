import { BALANCER_HP } from '../constants.ts';
import { build } from '../effects.ts';
import { selBuildTile } from '../targets.ts';
import type { CardDef } from '../types.ts';

export const balancerCard: CardDef = { name: 'ロードバランサー', en: 'Load Balancer', cost: 1, type: '設置', text: `ランナーの隣に設置する（耐久${BALANCER_HP}・盤に1人1つまで）。自分の手番の始めに、隣にある自分の設備の「次に働くまでの数」を、もう1つ進める。`, steps: [selBuildTile('balancer')], play: (S, s, a, c) => build(S, s, 'balancer', a[0], c) };
