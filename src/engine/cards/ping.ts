import { PING_DMG } from '../constants.ts';
import { hit } from '../effects.ts';
import { baseOf, pieceAt } from '../pieces.ts';
import { pingTargets, tile } from '../targets.ts';
import type { CardDef } from '../types.ts';

export const pingCard: CardDef = { name: 'ピング', en: 'Ping', cost: 0, type: '攻撃', text: `盤のどこにいてもよい敵のユニット1つに、${PING_DMG}ダメージ。`, steps: [(S, s) => pingTargets(S, s).map(tile)], play: (S, s, a) => hit(S, s, pieceAt(S, a[0])!, PING_DMG, null, baseOf(S, s)) };
