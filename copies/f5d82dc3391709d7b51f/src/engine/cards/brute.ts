import { BRUTE_RANGE } from '../constants.ts';
import { dmgCap, firewallBlock, hit } from '../effects.ts';
import { pieceAt } from '../pieces.ts';
import { selActor, selFoe } from '../targets.ts';
import type { CardDef } from '../types.ts';

export const bruteCard: CardDef = { name: '総当たり攻撃', en: 'Brute Force', cost: 1, anyCpu: (S, _, a) => { const e = pieceAt(S, a[1])!; return Math.min(e.hp, dmgCap(S, e)) + firewallBlock(S, e); }, type: '攻撃', text: `好きな数の CPU を払い、ランナーが、${BRUTE_RANGE}マス以内の敵のユニット1つに、払った CPU と同じダメージ。`, steps: [selActor(), selFoe(BRUTE_RANGE, 0)], play: (S, s, a, _, n) => hit(S, s, pieceAt(S, a[1]), Math.floor(n / bruteCard.cost), null, a[0]) };
