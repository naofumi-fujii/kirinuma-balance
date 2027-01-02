import { draw } from '../effects.ts';
import type { CardDef } from '../types.ts';

export const rallyCard: CardDef = { name: '一斉起動', en: 'Wake Runner', cost: 1, type: '支援', text: '自分のランナーがもう一度動けるようになる。カードを1枚引く。', steps: [], play: (S, s) => { S.units.filter((u) => u.owner === s).forEach((u) => { u.moves = Math.max(u.moves, 1); }); draw(S, s, 1); } };
