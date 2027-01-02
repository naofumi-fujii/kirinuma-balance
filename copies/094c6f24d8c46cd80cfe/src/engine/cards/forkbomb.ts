import { hd } from '../board.ts';
import { wreck } from '../effects.ts';
import { pieceAt } from '../pieces.ts';
import { selActor } from '../targets.ts';
import type { Build, CardDef, Foe, Game, Pos, Unit } from '../types.ts';

export const forkTargets = (S: Game, p: Pos): (Unit | Build | Foe)[] => [pieceAt(S, p) as Unit, ...[...S.units, ...S.builds, ...S.foes].filter((e) => e.kind !== 'base' && hd(e, p) === 1)];

export const forkbombCard: CardDef = { name: 'フォークボム', en: 'Fork Bomb', cost: 2, type: '支援', text: '自分のランナーと、その隣のユニットすべて（コアサーバーは除く）を破壊する。', steps: [selActor()], play: (S, s, a) => forkTargets(S, a[0]).forEach((e) => wreck(S, s, e, 'forkbomb', a[0])) };
