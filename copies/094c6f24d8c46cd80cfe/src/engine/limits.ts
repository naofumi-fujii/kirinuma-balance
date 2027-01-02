import { seatCount } from './board.ts';
import { TURN_LIMIT, LEGACY_TURN_LIMIT } from './constants.ts';
import { baseOf } from './pieces.ts';
import { DEFAULT_STAGE, stageMap } from './stages.ts';
import type { StageChoice } from './stages.ts';
import type { GameMode, Game } from './types.ts';

export type TurnLimit = 40 | 60 | 80 | 90 | 100 | 999;
export const MAX_TURN_LIMIT = 999;
export const TURN_LIMITS: TurnLimit[] = [40, 60, 90, MAX_TURN_LIMIT];
export const TURN_LIMITS_4P: TurnLimit[] = [40, 60, 80, 100, MAX_TURN_LIMIT];
export const TURN_LIMIT_4P = 60;
export const TURN_LIMIT_TEAM = 80;
export const TURN_LIMIT_SURVIVAL = 80;
export const defaultTurnLimit = (mode: GameMode, stage: StageChoice = DEFAULT_STAGE, survival = false): TurnLimit =>
  (stage === 'random' ? undefined : stageMap(stage, mode).turnLimit) ?? (mode === 'duel' ? TURN_LIMIT : mode === 'team' ? TURN_LIMIT_TEAM : survival ? TURN_LIMIT_SURVIVAL : TURN_LIMIT_4P);
export const turnLimitsFor = (mode: GameMode) => (mode === 'duel' ? TURN_LIMITS : TURN_LIMITS_4P);
export function parseTurnLimit(s: string | null | undefined, mode: GameMode = 'duel'): TurnLimit | undefined {
  if (s === 'none') return MAX_TURN_LIMIT;
  return turnLimitsFor(mode).find((t) => String(t) === s);
}
export const turnLimitOrDefault = (t: TurnLimit | null | undefined, mode: GameMode = 'duel', stage: StageChoice = DEFAULT_STAGE, survival = false): TurnLimit => (t === undefined ? defaultTurnLimit(mode, stage, survival) : t ?? MAX_TURN_LIMIT);
export const turnLimitParam = (t: TurnLimit | null) => (t === null ? 'none' : String(t));
export const turnLimitName = (t: TurnLimit | null, mode: GameMode = 'duel') => (t === null ? '無制限' : mode === 'duel' || t % seatCount(mode) ? `${t}手番` : `${t / seatCount(mode)}巡`);
export const turnLimitOf = (S: Pick<Game, 'turnLimit'>): number | null => (S.turnLimit === undefined ? LEGACY_TURN_LIMIT : S.turnLimit);

export const CORE_HPS: number[] = [20, 40, 60, 100];
export const parseCoreHp = (s: string | null | undefined): number | undefined => CORE_HPS.find((n) => String(n) === s);
export const coreHpOf = (S: Game): number => baseOf(S, 0).maxHp;

export type Botnet = 'off' | 'on' | 'worms';
export const BOTNETS: Botnet[] = ['off', 'on', 'worms'];
export const BOTNET_NAMES: Record<Botnet, string> = { off: 'なし', on: 'あり', worms: 'ワームも出る' };
export const parseBotnet = (s: string | null | undefined, worms?: string | null): Botnet => BOTNETS.find((b) => b === s) ?? (worms === 'on' ? 'worms' : 'on');
export const botnetOpts = (b: Botnet) => ({ nests: b !== 'off', worms: b === 'worms' });
export const botnetOf = (S: Pick<Game, 'noNests' | 'noWorms'>): Botnet => (S.noNests ? 'off' : S.noWorms ? 'on' : 'worms');
