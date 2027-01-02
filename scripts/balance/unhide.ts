import type { Action, Game, View } from '../../src/engine.ts';

export const unhide = (S: Game, V: View, a: Action): Action => (a.type === 'end' && V.players[V.you].hand.length !== S.players[V.you].hand.length ? { type: 'end' } : a);
