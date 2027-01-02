import { parseTurnLimit } from '../../src/engine.ts';
import type { GameMode, TurnLimit } from '../../src/engine.ts';

export const parseLimitArg = (s: string | undefined, mode: GameMode = 'duel'): TurnLimit | null | undefined => (s === 'none' ? null : parseTurnLimit(s, mode));
