import type { CardDef } from '../types.ts';

export const oilCard: CardDef = { name: 'スケールアップ', en: 'Scale Up', cost: 0, type: '支援', exhaust: true, text: 'CPU+2。使うとこの対戦の間なくなる。', steps: [], play: (S, s) => { S.players[s].energy += 2; } };
