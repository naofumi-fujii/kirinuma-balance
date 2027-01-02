import { SWAP_RANGE } from '../constants.ts';
import { BUILD } from '../defs.ts';
import { heroStep, hit, landed, log, ownerLabel, settle } from '../effects.ts';
import { touchRigs } from '../rigs.ts';
import { energyRule, STD_ENERGY } from '../energy.ts';
import type { EnergyRule } from '../energy.ts';
import { alive, unitAt, pieceAt, isFixture, entName, enemiesNear } from '../pieces.ts';
import { swapsBuilds } from '../rule-version.ts';
import { selActor, swapPartners, tile } from '../targets.ts';
import type { Build, CardDef, Game, Seat, Unit, Piece } from '../types.ts';

const text = (R: EnergyRule) => `ランナーが、${SWAP_RANGE}マス以内のランナー・bot・設備・ワームのどれか（自分のも可）と入れ替わり、移った先の隣の敵のユニットすべてに${R.swap}ダメージ。`;
export const swapCard: CardDef = { name: 'アドレス交換', en: 'Address Swap', cost: 1, type: '支援', text: text(STD_ENERGY), textOf: text, steps: [selActor((S, s, u) => swapPartners(S, s, u).length > 0), (S, s, a) => swapPartners(S, s, a[0]).map(tile)], play: (S, s, a) => swapPos(S, s, unitAt(S, a[0])!, pieceAt(S, a[1])!) };

function swapPos(S: Game, s: Seat, u: Unit, e: Piece) {
  if (isFixture(e) && !swapsBuilds(S)) { hit(S, s, e, energyRule(S).swap, null, u); return; }
  const p = { q: u.q, r: u.r };
  u.q = e.q; u.r = e.r;
  e.q = p.q; e.r = p.r;
  log(S, s, `自分の${entName(u)}と${ownerLabel(S, e, s)}${entName(e)}の位置を入れ替えた。`);
  touchRigs(S, e);
  touchRigs(S, u);
  landed(S, u);
  if (BUILD[e.kind]) settle(S, e as Build); else landed(S, e);
  heroStep(S, u);
  heroStep(S, e);
  if (!alive(S, u)) return;
  enemiesNear(S, s, u, 1).forEach((x) => hit(S, s, x, energyRule(S).swap, null, u));
}
