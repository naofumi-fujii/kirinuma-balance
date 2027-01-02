import { RANSOMWARE_DMG, RANSOMWARE_HP } from '../constants.ts';
import { build } from '../effects.ts';
import { selBuildTile } from '../targets.ts';
import type { CardDef } from '../types.ts';

export const ransomwareCard: CardDef = { name: 'ランサムウェア', en: 'Ransomware', cost: 2, type: '設置', text: `ランナーの隣に設置する（耐久${RANSOMWARE_HP}・盤に1人1つまで）。どの手番の始めにも、耐久の一番多いコアサーバーに${RANSOMWARE_DMG}ダメージ（同じなら、そのすべてに）。`, steps: [selBuildTile('ransomware')], play: (S, s, a, c) => build(S, s, 'ransomware', a[0], c) };
