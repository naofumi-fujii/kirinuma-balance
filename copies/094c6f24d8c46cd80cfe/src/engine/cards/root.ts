import { autoTargets } from '../auto-attack.ts';
import { keepCalm } from '../auto-bots.ts';
import { joinBalancer, nearestEnemyBase } from '../builds.ts';
import { UNIT, BUILD, FOE } from '../defs.ts';
import { log, ownerLabel, returnCard } from '../effects.ts';
import { replan } from '../foes.ts';
import { pieceAt, isNeutral, singleIn, canSteer, entName, spawnEvery, unitLv, worksAtOnce } from '../pieces.ts';
import { locksStay, lootWaits } from '../rule-version.ts';
import { seatName } from '../seats.ts';
import { selActor, rootTargets, tile } from '../targets.ts';
import type { Build, CardDef, Game, Seat, Pos, Piece, Foe, Unit } from '../types.ts';

export const rootCard: CardDef = { name: 'ルート奪取', en: 'Root Access', cost: 2, costUntil: { rules: 80, cpu: 3 }, type: '支援', text: 'ランナーの隣の、敵のbotか設備1つを自分のものにする（耐久はそのまま）。奪ったbotと設備は、その手番の間は待機中になる（動けず、攻撃もしない）。「パッチ適用」で守られていれば、奪う代わりにその守りをはがす。コアサーバーとランナーは奪えない。', steps: [selActor(), Object.assign((S: Game, s: Seat, a: Pos[]) => rootTargets(S, s, a[0]).map(tile), { foe: () => 1 })], play: (S, s, a) => rootAccess(S, s, pieceAt(S, a[1])!) };

function rootAccess(S: Game, s: Seat, e: Piece) {
  if (isNeutral(e)) {
    e.target = nearestEnemyBase(S, s, e).owner;
    replan(S, e as Foe);
    log(S, s, `${entName(e)}を奪い、${seatName(S, e.target)}のコアサーバーへ向かわせた。`);
    return;
  }
  const name = `${ownerLabel(S, e, s)}${entName(e)}${unitLv(e) ? ` Lv${unitLv(e)}` : ''}`;
  if (e.safe !== undefined && locksStay(S)) { delete e.safe; log(S, s, `${name}の守りをはがした。`); return; }
  log(S, s, `${name}を奪った。`);
  if (singleIn(S, e.kind)) { returnCard(S, e as Unit | Build); e.taken = true; }
  if (UNIT[e.kind] && canSteer(e)) e.taken = true;
  e.owner = s;
  if (UNIT[e.kind] || (BUILD[e.kind] && !worksAtOnce(e.kind) && lootWaits(S))) e.sick = true;
  delete e.off;
  keepCalm(S, e);
  if (BUILD[e.kind]?.makes || BUILD[e.kind]?.worms) e.spawn = spawnEvery(S, e.kind as Build['kind']);
  if (BUILD[e.kind]) joinBalancer(S, e as Build);
  if (FOE[e.kind]) { e.target = nearestEnemyBase(S, s, e).owner; replan(S, e as Foe); }
  for (const b of S.builds) if (BUILD[b.kind].watch) b.near = autoTargets(S, b).map((x) => x.id);
}
