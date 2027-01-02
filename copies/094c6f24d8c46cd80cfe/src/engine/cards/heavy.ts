import { FIREWALL_BLOCK } from '../constants.ts';
import { UNIT } from '../defs.ts';
import { summon } from '../effects.ts';
import { selSummonOne } from '../targets.ts';
import type { CardDef } from '../types.ts';

export const heavyCard: CardDef = { name: 'ファイアウォールbotを起動', en: 'Deploy Firewall Bot', cost: 1, type: '起動', text: `ファイアウォールbot（耐久${UNIT.heavy.hp}・動けない・盤に1人1つまで）を自分の設備（コアサーバーも）の隣に起動する。隣の自分のユニットが受けるダメージを${FIREWALL_BLOCK}減らす。`, steps: [selSummonOne('heavy')], play: (S, s, a, c) => summon(S, s, 'heavy', a[0], c) };
