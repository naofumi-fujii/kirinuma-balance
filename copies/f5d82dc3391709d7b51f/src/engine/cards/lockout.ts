import { LOCKOUT_CAP, LOCKOUT_HP } from '../constants.ts';
import { build } from '../effects.ts';
import { selBuildTile } from '../targets.ts';
import type { CardDef } from '../types.ts';

export const lockoutCard: CardDef = { name: 'アカウントロック', en: 'Account Lockout', cost: 2, type: '設置', text: `ランナーの隣に設置する（耐久${LOCKOUT_HP}・盤に1人1つまで）。この設備と、隣の自分のユニットは、1回に受けるダメージが${LOCKOUT_CAP}までになる。`, steps: [selBuildTile('lockout')], play: (S, s, a, c) => build(S, s, 'lockout', a[0], c) };
