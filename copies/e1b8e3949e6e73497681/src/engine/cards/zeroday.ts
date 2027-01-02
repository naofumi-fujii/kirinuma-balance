import { ZERODAY_DMG } from '../constants.ts';
import { hit } from '../effects.ts';
import { enemiesNear, pieceAt } from '../pieces.ts';
import { selActor, selFoe } from '../targets.ts';
import type { CardDef } from '../types.ts';

export const zerodayCard: CardDef = { name: 'ゼロデイ攻撃', en: 'Zero-Day Attack', cost: 0, type: '攻撃', cpuOnly: true, text: `コンピュータ専用。ランナーが、隣の敵のユニット1つに${ZERODAY_DMG}ダメージ。`, steps: [selActor((S, s, u) => enemiesNear(S, s, u, 1).length > 0), selFoe(1, 0)], play: (S, s, a) => hit(S, s, pieceAt(S, a[1]), ZERODAY_DMG, null, a[0], 'zeroday') };
