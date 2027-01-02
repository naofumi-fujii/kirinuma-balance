import type { Action, CardId, Fx, FxCard, Game, Pos, Seat, View } from './engine.ts';

export interface CardPlay { by: Seat; card: CardId; targets: Pos[]; after: number; cpu?: number }

export const PLAY_CARDS = ['pot', 'twin', 'sweep', 'shove', 'lunge', 'swap', 'jab', 'levelup', 'brute', 'ping'] as const satisfies readonly CardId[];
export type PlayCard = (typeof PLAY_CARDS)[number];

export type AttackFx = Omit<Fx, 'card'> & { card?: FxCard | PlayCard; play?: number; aim?: Pos; start?: Pos; begin?: true; cpu?: number };

export function cardPlayOf(g: Pick<Game, 'logs'>, by: Seat, action: Action, after: number): CardPlay | null {
  if (action.type !== 'play') return null;
  const l = g.logs.findLast((x) => x.card);
  return l?.card ? { by, card: l.card, targets: action.targets.map(({ q, r }) => ({ q, r })), after, ...(l.cpu !== undefined && { cpu: l.cpu }) } : null;
}

export function justPlayed(prev: Pick<View, 'logs'>, view: Pick<View, 'logs'>): boolean {
  const last = (v: Pick<View, 'logs'>) => v.logs.findLast((l) => l.card)?.n;
  return last(view) !== undefined && last(view) !== last(prev);
}

export function withPlay(list: readonly Fx[], play: CardPlay | null | undefined): AttackFx[] {
  const card = PLAY_CARDS.find((c) => c === play?.card);
  if (!play || !card) return [...list];
  return list.map((f) => (f.card || f.n <= play.after ? f : { ...f, card, by: play.by, play: play.after, aim: play.targets.at(-1), start: play.targets[0], ...(play.cpu !== undefined && { cpu: play.cpu }) }));
}

export const cardHits = (view: Pick<View, 'fx'>, play: CardPlay): boolean => withPlay(view.fx ?? [], play).some((f) => f.card === play.card && f.play === play.after);

export function strikerOf(view: Pick<View, 'builds' | 'fallen'>, f: Pick<AttackFx, 'card' | 'from'>): 'core' | 'guard' | 'worm' | null {
  if (f.card === 'auto') return 'worm';
  if (f.card !== 'aura') return null;
  const cores = [...view.builds.filter((b) => b.kind === 'base'), ...(view.fallen ?? []).map((x) => x.base)];
  return cores.some((b) => b.q === f.from?.q && b.r === f.from.r) ? 'core' : 'guard';
}
