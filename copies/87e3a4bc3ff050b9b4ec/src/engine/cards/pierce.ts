import { neighbors, radiusOf } from '../board.ts';
import { PIERCE_LEN } from '../constants.ts';
import { hit } from '../effects.ts';
import { enemiesNear } from '../pieces.ts';
import { selActor, pierceLine } from '../targets.ts';
import type { CardDef, Game, Pos } from '../types.ts';

export const pierceCard: CardDef = { name: '貫通パケット', en: 'Piercing Packet', cost: 1, costUntil: { rules: 64, cpu: 2 }, type: '攻撃', text: `ランナーの隣から、選んだ向きにまっすぐ${PIERCE_LEN}マスの、敵のユニットすべてに3ダメージ。遮断区画で止まる。`, steps: [selActor(), (S, s, a) => pierceDirs(S, a[0])], play: (S, s, a) => pierceLine(S, a[0], a[1]).flatMap((t) => enemiesNear(S, s, t, 0)).forEach((e) => hit(S, s, e, 3, null, a[0], 'pierce')) };

function pierceDirs(S: Game, u: Pos): Pos[] { return neighbors(u, radiusOf(S)).filter((t) => pierceLine(S, u, t).length > 0); }
