import { isOut, placeName, modeOf } from './board.ts';
import type { Game, Seat } from './types.ts';

export const nextSeat = (S: Pick<Game, 'players' | 'reverse' | 'fallen'>, s: Seat): Seat => {
  const n = S.players.length, step = S.reverse ? n - 1 : 1;
  let x = (s + step) % n;
  while (x !== s && isOut(S, x)) x = (x + step) % n;
  return x;
};
export type SeatOrder = Pick<Game, 'players' | 'reverse' | 'first'>;
export const seatOrder = (S: SeatOrder, s: Seat) => { const n = S.players.length; return ((S.reverse ? S.first - s : s - S.first) + n) % n + 1; };
export const seatName = (S: SeatOrder, s: Seat) => `P${seatOrder(S, s)}`;
export const seatsInOrder = (S: SeatOrder): Seat[] => S.players.map((_, s) => s).sort((a, b) => seatOrder(S, a) - seatOrder(S, b));
export function seatNamesInLog(S: SeatOrder & Pick<Game, 'mode'>, text: string, name: (s: Seat) => string = (s) => seatName(S, s)): string {
  const seats = seatsInOrder(S);
  return text
    .replace(/(南西|南東|北東|北西|南|北)(の守り手|(?=\d))/g, (m, place: string, old: string) => {
      const s = seats.find((x) => placeName(modeOf(S), x) === place);
      return s === undefined ? m : `${seatName(S, s)}${old ? '' : ' '}`;
    })
    .replace(/\bP([1-4])\b/g, (m, n: string) => { const s = seats[Number(n) - 1]; return s === undefined ? m : name(s); });
}
