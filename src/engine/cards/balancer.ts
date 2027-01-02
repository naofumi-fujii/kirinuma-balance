import { BALANCER_HP, BALANCER_PERIOD, BALANCER_RANGE } from '../constants.ts';
import { build } from '../effects.ts';
import { selBuildTile } from '../targets.ts';
import type { CardDef } from '../types.ts';

export const balancerCard: CardDef = { name: 'ロードバランサー', en: 'Load Balancer', cost: 1, type: '設置', text: `ランナーの隣に設置する（耐久${BALANCER_HP}・盤に1人1つまで）。${BALANCER_RANGE}マス以内にある自分の設備は、次の自分の手番に働き、その後は${BALANCER_PERIOD}手番ごとに働く。`, steps: [selBuildTile('balancer')], play: (S, s, a, c) => build(S, s, 'balancer', a[0], c) };
