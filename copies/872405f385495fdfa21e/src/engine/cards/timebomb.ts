import { TIMEBOMB_DMG, TIMEBOMB_HP, TIMEBOMB_RANGE, TIMEBOMB_TURNS } from '../constants.ts';
import { build } from '../effects.ts';
import { selBuildTile } from '../targets.ts';
import type { CardDef } from '../types.ts';

export const timebombCard: CardDef = { name: 'タイムボム', en: 'Time Bomb', cost: 2, type: '設置', text: `ランナーの隣に設置する（耐久${TIMEBOMB_HP}・盤に1人1つまで）。${TIMEBOMB_TURNS}手番後の自分の手番の始めに爆発し、${TIMEBOMB_RANGE}マス以内のユニットすべてに、敵味方を問わず${TIMEBOMB_DMG}ダメージを与えて消える。`, steps: [selBuildTile('timebomb')], play: (S, s, a, c) => build(S, s, 'timebomb', a[0], c) };
