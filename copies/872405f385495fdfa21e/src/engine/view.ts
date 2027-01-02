import { allied } from './board.ts';
import type { Game, Seat, View } from './types.ts';

export function viewFor(S: Game, s: Seat): View {
  const V: View = JSON.parse(JSON.stringify(S));
  delete V.seed; delete V.rng;
  V.you = s;
  for (const p of V.players) {
    p.drawCount = p.drawPile.length; p.drawPile = [];
    p.handCount = p.hand.length;
  }
  return V;
}

export function cpuView<T extends View>(V: T): T {
  return { ...V, players: V.players.map((p, i) => (allied(V, i, V.you) ? p : { ...p, hand: [] })) };
}


