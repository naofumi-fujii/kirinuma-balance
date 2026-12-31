import { SWEEP_RANGE } from '../constants.ts';
import { hit } from '../effects.ts';
import { enemiesNear } from '../pieces.ts';
import { selActor } from '../targets.ts';
import type { CardDef } from '../types.ts';

export const sweepCard: CardDef = { name: 'ブロードキャスト攻撃', en: 'Broadcast Attack', cost: 1, type: '攻撃', text: `ランナーから${SWEEP_RANGE}マス以内の、敵のユニットすべてに2ダメージ。`, steps: [selActor((S, s, u) => enemiesNear(S, s, u, SWEEP_RANGE).length > 0)], play: (S, s, a) => enemiesNear(S, s, a[0], SWEEP_RANGE).forEach((e) => hit(S, s, e, 2, null, a[0])) };
