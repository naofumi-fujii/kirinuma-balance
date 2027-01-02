import { allied } from '../board.ts';
import { DDOS_DMG } from '../constants.ts';
import { hit } from '../effects.ts';
import { baseOf } from '../pieces.ts';
import type { CardDef } from '../types.ts';

export const ddosCard: CardDef = { name: 'DDoS', en: 'DDoS', cost: 0, type: '攻撃', cpuOnly: true, text: `コンピュータ専用。敵のユニットすべてに${DDOS_DMG}ダメージ。`, steps: [], play: (S, s) => [...S.units, ...S.builds, ...S.foes].filter((e) => !allied(S, s, e.owner)).forEach((e) => hit(S, s, e, DDOS_DMG, null, baseOf(S, s), 'ddos')) };
