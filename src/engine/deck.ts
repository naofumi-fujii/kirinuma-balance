import { CARDS } from './cards/index.ts';
import { isSingle } from './pieces.ts';
import { killDestroys, stopsHeroes } from './rule-version.ts';
import type { CardId } from './types.ts';

export const DECK: CardId[] = ['jab', 'jab', 'tower', 'twin', 'lunge', 'shove', 'levelup', 'root', 'factory', 'c2', 'kill', 'downgrade'];
export const DECK_86: CardId[] = ['jab', 'jab', 'tower', 'heal', 'twin', 'lunge', 'shove', 'levelup', 'root', 'factory', 'c2', 'kill'];
export const DECK_75: CardId[] = ['jab', 'jab', 'tower', 'sweep', 'heal', 'twin', 'lunge', 'shove', 'levelup', 'root', 'factory', 'c2'];
export const CPU_DECK: CardId[] = [...DECK];
export const deckOf = (S: { rules?: number }, cpu: boolean): CardId[] => (!killDestroys(S) ? DECK_75 : !stopsHeroes(S) ? DECK_86 : cpu ? CPU_DECK : DECK);

export const DECK_SIZE = 12;
export const DECK_MAX_COPIES = 2;
export const maxCopies = (id: CardId) => (isSingle(id) ? 1 : DECK_MAX_COPIES);
export const COPIES_RULE = `盤に1人1つまでのカードは1枚まで、ほかのカードは${DECK_MAX_COPIES}枚まで`;
export const DECK_CHOICES: CardId[] = ['jab', 'tower', 'sweep', 'heal', 'twin', 'lunge', 'shove', 'levelup', 'root', 'factory', 'c2', 'pot', 'pierce', 'swap', 'heavy', 'kill', 'brute', 'escalate', 'restore', 'throttle', 'tarpit', 'timebomb', 'balancer', 'downgrade', 'bluescreen', 'lockout', 'overclock', 'hexbomb', 'forkbomb', 'ransomware', 'ping'];

export type DeckCheck = { ok: true; deck: CardId[] } | { ok: false; error: string };

export function validateDeck(x: unknown): DeckCheck {
  if (!Array.isArray(x)) return { ok: false, error: '山札がカードの並びではありません' };
  if (x.length !== DECK_SIZE) return { ok: false, error: `山札は${DECK_SIZE}枚ちょうどです（${x.length}枚）` };
  const bad = x.find((id) => !DECK_CHOICES.includes(id as CardId));
  if (bad !== undefined) return { ok: false, error: `選べないカードです（${String(bad)}）` };
  const ids = x as CardId[];
  const count = (id: CardId) => ids.filter((c) => c === id).length;
  const over = DECK_CHOICES.find((id) => count(id) > maxCopies(id));
  if (over) return { ok: false, error: `「${CARDS[over].name}」は${maxCopies(over)}枚までです` };
  return { ok: true, deck: sortDeck(ids) };
}

export function sortDeck(ids: readonly CardId[]): CardId[] {
  const rank = (id: CardId) => { const i = DECK_CHOICES.indexOf(id); return i < 0 ? DECK_CHOICES.length : i; };
  return [...ids].sort((a, b) => rank(a) - rank(b));
}
