import { TOWER_HP, TOWER_DMG } from '../constants.ts';
import { build } from '../effects.ts';
import { selBuildTile } from '../targets.ts';
import type { CardDef } from '../types.ts';

export const towerCard: CardDef = { name: '侵入防止ノード（IPS）', en: 'Intrusion Prevention System', cost: 3, type: '設置', text: `ランナーの隣に設置する（耐久${TOWER_HP}・盤に1人1つまで）。隣の敵のユニットに、入ってきたときと自分の手番の終わりに${TOWER_DMG}ダメージ。置いた手番の間は待機中になる（攻撃しない）。`, steps: [selBuildTile('tower')], play: (S, s, a, c) => build(S, s, 'tower', a[0], c) };
