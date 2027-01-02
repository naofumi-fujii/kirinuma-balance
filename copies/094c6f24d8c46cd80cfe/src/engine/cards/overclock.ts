import { moveAgain } from '../effects.ts';
import { canMoveAgain, unitAt } from '../pieces.ts';
import { selActor } from '../targets.ts';
import type { CardDef } from '../types.ts';

export const overclockCard: CardDef = { name: 'オーバークロック', en: 'Overclock', cost: 1, type: '支援', text: '自分のランナーは、この手番にもう1回動ける。', steps: [selActor((_S, _s, u) => canMoveAgain(u))], play: (S, s, a) => moveAgain(S, s, unitAt(S, a[0])!) };
