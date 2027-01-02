import { isEnemy } from '../board.ts';
import { DOWNGRADE_LV, LEVELUP_HP } from '../constants.ts';
import { lowerLevel } from '../effects.ts';
import { canSteer, unitAt, unitLv } from '../pieces.ts';
import { tile } from '../targets.ts';
import type { CardDef, Unit } from '../types.ts';

export const downgradedLv = (u: Unit, n: number): number => Math.max(1, unitLv(u) - Math.floor(n / downgradeCard.cost) * DOWNGRADE_LV);

export const downgradeCard: CardDef = { name: 'ダウングレード', en: 'Downgrade', cost: 1, anyCpu: (S, _s, a) => Math.ceil((unitLv(unitAt(S, a[0])!) - 1) / DOWNGRADE_LV), type: '支援', text: `好きな数の CPU を払い、敵のランナー1体（盤のどこにいてもよい）のレベルを、払った CPU 1 ごとに${DOWNGRADE_LV}下げる（Lv1 まで）。1レベルごとに耐久の上限が${LEVELUP_HP}減る。`, steps: [(S, s) => S.units.filter((u) => isEnemy(S, s, u.owner) && canSteer(u) && unitLv(u) > 1).map(tile)], play: (S, s, a, _, n) => { const u = unitAt(S, a[0])!; lowerLevel(S, s, u, unitLv(u) - downgradedLv(u, n)); } };
