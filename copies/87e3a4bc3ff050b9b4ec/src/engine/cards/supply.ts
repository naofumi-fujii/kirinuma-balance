import { draw } from '../effects.ts';
import type { CardDef } from '../types.ts';

export const supplyCard: CardDef = { name: 'ダウンロード', en: 'Download', cost: 1, type: '支援', text: 'カードを2枚引く。', steps: [], play: (S, s) => draw(S, s, 2) };
