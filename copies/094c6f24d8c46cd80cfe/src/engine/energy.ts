import {
  START_CPU, SECOND_CPU, CORE_CPU, RIG_CPU, BASE_HP, JAB_DMG, LUNGE_DMG, SHOVE_DMG, SHOVE_BLOCKED_DMG, SWAP_DMG, HEAL_HP, SUMMON_COST, DASH_COST,
} from './constants.ts';
import { coreGivesTwo, secondGetsMore, swapOnly } from './rule-version.ts';
import type { Game } from './types.ts';

export type EnergyMode = 'std' | 'more' | 'inf';
export const ENERGY_MODES: EnergyMode[] = ['std', 'more', 'inf'];

export interface EnergyRule {
  mode: EnergyMode;
  label: string;
  inf: boolean;
  start: number;
  carry: boolean;
  regen: number;
  summon: number;
  dash: number;
  coreHp: number;
  rigDraw: number;
  jab: number; lunge: number; shove: number; shoveBlocked: number; swap: number; heal: number;
}
const STD: EnergyRule = {
  mode: 'std', label: '3', inf: false, start: START_CPU, carry: true, regen: CORE_CPU, summon: SUMMON_COST, dash: DASH_COST, coreHp: BASE_HP, rigDraw: 0,
  jab: JAB_DMG, lunge: LUNGE_DMG, shove: SHOVE_DMG, shoveBlocked: SHOVE_BLOCKED_DMG, swap: SWAP_DMG, heal: HEAL_HP,
};
export const ENERGY_RULES: Record<EnergyMode, EnergyRule> = {
  std: STD,
  more: { ...STD, mode: 'more', label: '7', start: 7, carry: false, regen: 0, coreHp: 60, rigDraw: 1 },
  inf: { ...STD, mode: 'inf', label: '∞', inf: true, start: 0, carry: false, regen: 0, summon: 0, dash: 0, coreHp: 60, rigDraw: 1, jab: 5, lunge: 4, shove: 3, shoveBlocked: 3, swap: 3, heal: 6 },
};
export const STD_ENERGY = STD;
const STD_62: EnergyRule = { ...STD, start: 2, regen: 1 };

export const energyRule = (S: Pick<Game, 'energyMode' | 'rules'>): EnergyRule => (S.energyMode ? ENERGY_RULES[S.energyMode] : coreGivesTwo(S) ? STD : STD_62);
export const swapDmg = (S: Pick<Game, 'energyMode' | 'rules'>): number => (swapOnly(S) ? 0 : energyRule(S).swap);
export const secondCpu = (S: Pick<Game, 'mode' | 'energyMode' | 'rules'>): number => ((S.mode ?? 'duel') === 'duel' && secondGetsMore(S) && energyRule(S).carry ? SECOND_CPU : 0);
export const parseEnergyMode = (s: string | null | undefined): EnergyMode | undefined => ENERGY_MODES.find((m) => m === s);

export const gainText = (R: EnergyRule, cpu: number, cards: number, sep = '、') => (R.inf ? `カード${cards}枚` : `CPU+${cpu}${sep}カード${cards}枚`);
export const rigText = (R: EnergyRule) => `毎ターン${[...(R.inf ? [] : [`CPU+${RIG_CPU}`]), ...(R.rigDraw ? [`引くカード+${R.rigDraw}枚`] : [])].join('、')}`;
