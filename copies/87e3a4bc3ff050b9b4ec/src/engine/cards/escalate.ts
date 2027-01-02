import { isEnemy } from '../board.ts';
import { GUARD_MAX_LV, LEVELUP_HP } from '../constants.ts';
import { raiseLevel } from '../effects.ts';
import { canSteer, unitAt, unitLv } from '../pieces.ts';
import { catchesUp } from '../rule-version.ts';
import { selUnit } from '../targets.ts';
import type { CardDef, Game, Seat, Unit } from '../types.ts';

export const escalateTop = (S: Game, s: Seat): number => (catchesUp(S) ? Math.max(0, ...S.units.filter((u) => isEnemy(S, s, u.owner) && canSteer(u)).map(unitLv)) : GUARD_MAX_LV);
const perLevel = (S: Game): number => (catchesUp(S) ? escalateCard.cost : escalateCard.costUntil!.cpu);
export const escalatedLv = (S: Game, u: Unit, n: number): number => Math.max(unitLv(u), Math.min(unitLv(u) + Math.floor(n / perLevel(S)), escalateTop(S, u.owner)));

export const escalateCard: CardDef = { name: '権限昇格', en: 'Privilege Escalation', cost: 1, costUntil: { rules: 82, cpu: 3 }, anyCpu: (S, s, a) => escalateTop(S, s) - unitLv(unitAt(S, a[0])!), type: '支援', text: `好きな数の CPU を払い、自分のランナーのレベルを、払った CPU 1 ごとに1上げる（一番レベルの高い敵のランナーと同じレベルまで）。1レベルごとに耐久の上限が${LEVELUP_HP}増え、耐久は全回復する。`, steps: [selUnit((S, s, u) => canSteer(u) && unitLv(u) > 0 && unitLv(u) < escalateTop(S, s))], play: (S, s, a, _, n) => { const u = unitAt(S, a[0])!; raiseLevel(S, u, escalatedLv(S, u, n) - unitLv(u)); } };
