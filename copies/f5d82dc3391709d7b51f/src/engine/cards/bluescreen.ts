import { hd, isEnemy } from '../board.ts';
import { BLUESCREEN_RANGE } from '../constants.ts';
import { wreck } from '../effects.ts';
import { canSteer, unitAt } from '../pieces.ts';
import { selActor, tile } from '../targets.ts';
import type { CardDef, Game, Pos, Seat, Unit } from '../types.ts';

export const crashTargets = (S: Game, s: Seat, p: Pos): Unit[] => S.units.filter((u) => isEnemy(S, s, u.owner) && canSteer(u) && hd(u, p) <= BLUESCREEN_RANGE);

export const bluescreenCard: CardDef = { name: 'ブルースクリーン', en: 'Blue Screen', cost: 1, type: '支援', text: `ランナーから${BLUESCREEN_RANGE}マス以内の、敵のランナー1体を破壊する。`, steps: [selActor(), Object.assign((S: Game, s: Seat, a: Pos[]) => crashTargets(S, s, a[0]).map(tile), { foe: () => BLUESCREEN_RANGE })], play: (S, s, a) => wreck(S, s, unitAt(S, a[1])!, 'bluescreen', a[0]) };
