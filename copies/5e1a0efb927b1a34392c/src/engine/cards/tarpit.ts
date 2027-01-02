import { TARPIT_HP } from '../constants.ts';
import { build } from '../effects.ts';
import { selBuildTile } from '../targets.ts';
import type { CardDef } from '../types.ts';

export const tarpitCard: CardDef = { name: 'ターピット', en: 'Tarpit', cost: 1, type: '設置', text: `ランナーの隣に設置する（耐久${TARPIT_HP}・盤に1人1つまで）。敵のユニットは、この設備の隣のマスに動くと、その手番はもう動けない。`, steps: [selBuildTile('tarpit')], play: (S, s, a, c) => build(S, s, 'tarpit', a[0], c) };
