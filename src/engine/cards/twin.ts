import { hit } from '../effects.ts';
import { pieceAt } from '../pieces.ts';
import { selActor, selFoe } from '../targets.ts';
import type { CardDef } from '../types.ts';

export const twinCard: CardDef = { name: '二重エクスプロイト', en: 'Double Exploit', cost: 2, type: '攻撃', text: 'ランナーが、2マス以内の敵のユニット1つに3ダメージを2回。', steps: [selActor(), selFoe(2, 0)], play: (S, s, a) => { const e = pieceAt(S, a[1]); hit(S, s, e, 3, null, a[0]); hit(S, s, e, 3, null, a[0]); } };
