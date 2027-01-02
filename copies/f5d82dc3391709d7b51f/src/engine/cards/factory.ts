import { AUTO_ATK, AUTO_STEPS, FACTORY_HP, FACTORY_PERIOD } from '../constants.ts';
import { build } from '../effects.ts';
import { selBuildTile } from '../targets.ts';
import type { CardDef } from '../types.ts';

export const factoryCard: CardDef = { name: 'ボットファクトリー', en: 'Bot Factory', cost: 2, costUntil: { rules: 90, cpu: 4 }, type: '設置', text: `ランナーの隣に設置する（耐久${FACTORY_HP}・盤に1人1つまで）。置いてから自分の${FACTORY_PERIOD}手番ごとに、隣の空いているマスすべてに自爆bot（Lv1）を出す。自爆botは、手番の終わりごとに一番近い敵のランナーかbot（いなければ敵のコアサーバー）へ${AUTO_STEPS}マス進み、敵のユニットに接触すると自爆して、その相手に${AUTO_ATK}ダメージ。手では動かせない。`, steps: [selBuildTile('factory')], play: (S, s, a, c) => build(S, s, 'factory', a[0], c) };
