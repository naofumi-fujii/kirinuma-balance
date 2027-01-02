import { zerodayCard } from './zeroday.ts';
import { ZERODAY_DMG } from '../constants.ts';
import type { CardDef } from '../types.ts';

export const zeroshotCard: CardDef = { name: 'ゼロデイ攻撃', en: 'One-Shot Zero-Day', cost: 1, type: '攻撃', exhaust: true, text: `ランナーが、隣の敵のユニット1つに${ZERODAY_DMG}ダメージ。使うとこの対戦の間なくなる。`, steps: zerodayCard.steps, play: zerodayCard.play };
