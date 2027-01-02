import { HEXBOMB_DMG, HEXBOMB_HP, HEXBOMB_TURNS } from '../constants.ts';
import { build } from '../effects.ts';
import { selBuildTile } from '../targets.ts';
import type { CardDef } from '../types.ts';

export const hexbombCard: CardDef = { name: 'ヘックスボム', en: 'Hex Bomb', cost: 2, type: '設置', text: `ランナーの隣に設置する（耐久${HEXBOMB_HP}・盤に1人1つまで）。${HEXBOMB_TURNS}手番後の自分の手番の始めに爆発し、6方向へまっすぐ、盤の端か遮断区画までのユニットすべてに、敵味方を問わず${HEXBOMB_DMG}ダメージを与えて消える。`, steps: [selBuildTile('hexbomb')], play: (S, s, a, c) => build(S, s, 'hexbomb', a[0], c) };
