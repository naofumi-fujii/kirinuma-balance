import { hit } from '../effects.ts';
import { enemiesNear } from '../pieces.ts';
import { selActor, selTileNear } from '../targets.ts';
import type { CardDef } from '../types.ts';

export const potCard: CardDef = { name: 'ロジックボム', en: 'Logic Bomb', cost: 2, type: '攻撃', text: 'ランナーから2マス以内のマスを選ぶ。そのマスと周り6マスの、敵のユニットすべてに3ダメージ。', steps: [selActor(), selTileNear(2, 0)], play: (S, s, a) => enemiesNear(S, s, a[1], 1).forEach((e) => hit(S, s, e, 3, null, a[0])) };
