import { autoTargets } from './auto-attack.ts';
import { modeOf, allied, hd, aliveSeats, same } from './board.ts';
import { nearestEnemyBase } from './builds.ts';
import {
  FIREWALL_BLOCK, C2_CPU, C2_DRAW, NEST_RESPAWN, nestReward, KILL_CORE_CPU, KILL_CORE_DRAW, HAND_MAX,
  GUARD_MAX_LV, LEVEL_KILLS, LEVELUP_HP, TIMEBOMB_DMG, TIMEBOMB_RANGE,
} from './constants.ts';
import { UNIT, BUILD, FOE } from './defs.ts';
import { energyRule } from './energy.ts';
import { planNest, replan, staleIntent } from './foes.ts';
import { againLeft, isNeutral, alive, entName, baseOf, boardCards, singleIn, movesPerTurn, unitAt, unitLv, canSteer, buildHp, spawnFirst, stepDmg, enemiesNear } from './pieces.ts';
import { finish, baseWinner } from './result.ts';
import { touchRigs } from './rigs.ts';
import { shuffle } from './rng.ts';
import { bootsReady, builtWaits } from './rule-version.ts';
import { seatName } from './seats.ts';
import { tile } from './targets.ts';
import type { Game, Seat, CardId, Fx, UnitKind, Pos, Unit, BuildKind, Build, Piece, FxCard, Foe, HandCard } from './types.ts';

export function log(S: Game, by: Seat | null, text: string, card?: CardId, cpu?: number) {
  if (card) S.cardLogN = (S.cardLogN ?? 0) + 1;
  S.logs.push(card ? { by, text, card, n: S.cardLogN, ...(cpu ? { cpu } : {}) } : { by, text });
  if (S.logs.length > 80) S.logs.shift();
}
function addFx(S: Game, ev: Omit<Fx, 'n'>) {
  S.fx ??= [];
  S.fxN = (S.fxN ?? 0) + 1;
  S.fx.push({ n: S.fxN, ...ev });
}
const FX_KEEP = 60;
export function trimFx(S: Game) {
  if (S.fx && S.fx.length > FX_KEEP) S.fx.splice(0, S.fx.length - FX_KEEP);
}
export function newUnit(S: Game, s: Seat, kind: UnitKind, t: Pos): Unit {
  const d = UNIT[kind];
  return { id: S.uid++, owner: s, kind, q: t.q, r: t.r, hp: d.hp, maxHp: d.hp, moves: movesPerTurn(S), ...(d.leveled ? { lv: 1 } : {}) };
}
export function summon(S: Game, s: Seat, kind: UnitKind, t: Pos, card?: HandCard) {
  const u: Unit = { ...newUnit(S, s, kind, t), ...(bootsReady(S) ? { fresh: true as const } : { sick: true }) };
  if (card && singleIn(S, kind)) u.card = card;
  S.units.push(u);
  log(S, s, `${UNIT[kind].name}を起動した。`);
  touchRigs(S, u);
}
export function build(S: Game, s: Seat, kind: BuildKind, t: Pos, card: HandCard) {
  const hp = buildHp(S, kind);
  const b: Build = { id: S.uid++, owner: s, kind, q: t.q, r: t.r, hp, maxHp: hp, ...(builtWaits(S) && !BUILD[kind].stops && !BUILD[kind].blasts ? { sick: true as const } : {}) };
  if (BUILD[kind].watch) b.near = autoTargets(S, b).map((e) => e.id);
  if (BUILD[kind].makes || BUILD[kind].worms || BUILD[kind].blasts) b.spawn = spawnFirst(S, kind);
  if (singleIn(S, kind)) b.card = card;
  S.builds.push(b);
  log(S, s, `${BUILD[kind].name}を設置した。`);
}
export function returnCard(S: Game, e: Unit | Build) {
  if (e.card) S.players[e.owner].discard.push(e.card);
  delete e.card;
}
export function moveTo(S: Game, s: Seat, u: Unit, t: Pos, walk = false) { u.q = t.q; u.r = t.r; touchRigs(S, u, walk); landed(S, u); heroStep(S, u, walk); }
export function landed(S: Game, e: Piece) {
  const pit = S.builds.some((b) => BUILD[b.kind].stops && hd(b, e) === 1 && !allied(S, b.owner, e.owner));
  if (pit && (FOE[e.kind] || (canSteer(e) && e.owner === S.cur))) {
    e.stuck = true;
    if (UNIT[e.kind]) e.moves = 0;
    log(S, S.cur, `${ownerLabel(S, e, S.cur)}${entName(e)}は「ターピット」の隣に来たので、この手番はもう動けない。`);
  }
  staleIntent(e);
}
export function heroStep(S: Game, e: Piece, walk = false) {
  if (S.result || !UNIT[e.kind] || !alive(S, e)) return;
  const u = e as Unit, d = stepDmg(S, u);
  const targets = d ? autoTargets(S, u).filter((x) => x.kind !== 'base') : [];
  if (!targets.length) return;
  const src = `動いたLv${unitLv(u)}の${UNIT[u.kind].name}`;
  const n = S.fxN;
  for (const x of targets) hit(S, u.owner, x, d, src, u, 'step');
  if (walk) for (const f of S.fx) if (f.n > n && f.card === 'step') f.walk = true;
}

export function ownerLabel(S: Game, e: Piece, by: Seat | null) {
  if (isNeutral(e)) return '';
  if (by !== null && e.owner === by) return '自分の';
  if (by === null || modeOf(S) !== 'duel') return `${seatName(S, e.owner!)}の`;
  return '相手の';
}
export function firewallBlock(S: Game, by: Seat | null, e: Piece): number {
  if (e.owner === null || allied(S, by, e.owner) || e.kind === 'heavy' || FOE[e.kind]) return 0;
  return S.units.some((u) => u.kind === 'heavy' && u.owner === e.owner && hd(u, e) === 1) ? FIREWALL_BLOCK : 0;
}
export function hit(S: Game, by: Seat | null, e: Piece | undefined, d: number, src: string | null, from: Pos | null, card?: FxCard) {
  if (!e || !alive(S, e) || S.result) return;
  const blocked = Math.min(d, firewallBlock(S, by, e));
  d -= blocked;
  const before = e.hp;
  e.hp -= d;
  log(S, by, `${src ? src + 'が' : ''}${ownerLabel(S, e, by)}${entName(e)}に${d}ダメージ。${blocked ? `（ファイアウォールbotが${blocked}防いだ）` : ''}`);
  addFx(S, { from: from ? tile(from) : null, to: tile(e), id: e.id, kind: e.kind, owner: e.owner, dmg: d, before, hp: Math.max(0, e.hp), maxHp: e.maxHp, killed: e.hp <= 0 && (e.kind !== 'base' || !!S.survival), ...(blocked ? { blocked } : {}), ...(e.auto ? { auto: true as const } : {}), ...(card ? { card, by } : {}), ...(card === 'boom' ? { bomb: { id: (from as Unit).id, hp: (from as Unit).hp, maxHp: (from as Unit).maxHp } } : {}) });
  if (e.hp <= 0) fell(S, by, e, from);
}
export function wreck(S: Game, by: Seat, b: Build) {
  const before = b.hp;
  b.hp = 0;
  addFx(S, { from: null, to: tile(b), id: b.id, kind: b.kind, owner: b.owner, dmg: before, before, hp: 0, maxHp: b.maxHp, killed: true, card: 'kill', by });
  fell(S, by, b, null);
}
export const blastTargets = (S: Game, b: Build): Piece[] => enemiesNear(S, b.owner, b, TIMEBOMB_RANGE);
export function blowUp(S: Game, b: Build) {
  const targets = blastTargets(S, b), name = entName(b);
  S.builds.splice(S.builds.indexOf(b), 1);
  returnCard(S, b);
  log(S, b.owner, `${name}が爆発した。`);
  addFx(S, { from: null, to: tile(b), id: b.id, kind: b.kind, owner: b.owner, dmg: 0, before: b.hp, hp: 0, maxHp: b.maxHp, killed: true, card: 'timebomb', by: b.owner });
  for (const e of targets) hit(S, b.owner, e, TIMEBOMB_DMG, name, b, 'timebomb');
}
function fell(S: Game, by: Seat | null, e: Piece, from: Pos | null) {
  if (e.kind === 'base' && S.survival) { e.hp = 0; eliminate(S, e as Build, by); creditKill(S, by, from); return; }
  if (e.kind === 'base') { e.hp = 0; finish(S, baseWinner(S, e.owner!, by), 'base_destroyed', { lost: e.owner!, by }); log(S, e.owner, 'コアサーバーが落ちた。'); return; }
  if (UNIT[e.kind]) { S.units.splice(S.units.indexOf(e as Unit), 1); returnCard(S, e as Unit); }
  else if (BUILD[e.kind]) { S.builds.splice(S.builds.indexOf(e as Build), 1); returnCard(S, e as Build); }
  else S.foes.splice(S.foes.indexOf(e as Foe), 1);
  log(S, by, `${ownerLabel(S, e, by)}${entName(e)}を落とした！`);
  creditKill(S, by, from);
  if (BUILD[e.kind]?.worms && by !== null) {
    const when = gainCpu(S, by, C2_CPU); draw(S, by, C2_DRAW);
    log(S, by, `C2サーバーを壊した。${when}カードを${C2_DRAW}枚引いた。`);
  }
  if (!FOE[e.kind]?.nest) return;
  if (NEST_RESPAWN > 0) (S.respawns ??= []).push({ q: e.q, r: e.r, timer: NEST_RESPAWN });
  if (by !== null) {
    const p = S.players[by];
    const { cpu, draw: n } = nestReward(S, p.nests ?? 0);
    p.nests = (p.nests ?? 0) + 1;
    const when = gainCpu(S, by, cpu); draw(S, by, n);
    log(S, by, `ボットネットを落とした。${when}カードを${n}枚引いた。`);
  }
}

export function raiseLevel(S: Game, u: Unit, n = 1) {
  u.lv = unitLv(u) + n;
  u.maxHp += LEVELUP_HP * n;
  u.hp = u.maxHp;
  log(S, u.owner, `${entName(u)}が Lv${u.lv} になり、耐久が上限${u.maxHp}まで回復した。`);
}
function creditKill(S: Game, by: Seat | null, from: Pos | null) {
  const u = from && unitAt(S, from);
  if (!u || u.owner !== by || !unitLv(u) || !canSteer(u)) return;
  u.kills = (u.kills ?? 0) + 1;
  u.chain = (u.chain ?? 0) + 1;
  const up = u.kills % LEVEL_KILLS === 0 && unitLv(u) < GUARD_MAX_LV;
  if (up) raiseLevel(S, u);
  const acting = by === S.cur && !S.ending && !u.sick, again = acting && againLeft(S, u) > 0, throttled = acting && !!u.throttled;
  if (again) { u.again = (u.again ?? 0) + 1; u.moves++; log(S, by, `${UNIT[u.kind].name}がもう1回動ける。`); }
  if (throttled) log(S, by, `${UNIT[u.kind].name}は「レート制限」で、もう1回動けない。`);
  S.fx[S.fx.length - 1].hero = { id: u.id, ...tile(u), lv: unitLv(u), kills: u.kills, chain: u.chain, ...(up ? { up: true as const } : {}), ...(again ? { again: true as const } : {}), ...(throttled ? { throttled: true as const } : {}) };
}

function eliminate(S: Game, base: Build, by: Seat | null) {
  const s = base.owner;
  S.fallen = [...(S.fallen ?? []), { seat: s, turn: S.turn, by, base: { ...base } }];
  const left = aliveSeats(S);
  log(S, s, 'コアサーバーが落ちた。');
  log(S, null, `${seatName(S, s)}が脱落した（${left.length + 1}位）。`);
  if (left.length === 1) { finish(S, left[0], 'base_destroyed', { lost: s, by }); return; }
  const p = S.players[s];
  p.discard.push(...p.hand, ...boardCards(S, s));
  S.units = S.units.filter((u) => u.owner !== s);
  S.builds = S.builds.filter((b) => b.owner !== s);
  S.foes = S.foes.filter((f) => f.owner !== s);
  p.hand = [];
  p.energy = 0;
  delete p.nextEnergy;
  for (const k in S.rigs) if (S.rigs[k] === s) delete S.rigs[k];
  for (const f of S.foes) {
    if (FOE[f.kind].nest) { if (f.intent?.type === 'nest' && f.intent.target === s) planNest(S, f); continue; }
    if (f.target !== s) continue;
    f.target = f.owner !== null ? nearestEnemyBase(S, f.owner, f).owner : left.map((x) => baseOf(S, x)).sort((x, y) => hd(f, x) - hd(f, y))[0].owner;
    if (!S.ending) replan(S, f);
    else if (f.intent?.type === 'attack' && same(f.intent, base)) f.intent = { type: 'rest' };
  }
  if (by === null) return;
  const when = gainCpu(S, by, KILL_CORE_CPU);
  draw(S, by, KILL_CORE_DRAW);
  log(S, by, `${seatName(S, s)}を脱落させた。${when}カードを${KILL_CORE_DRAW}枚引いた。`);
}

function gainCpu(S: Game, s: Seat, n: number): string {
  const R = energyRule(S);
  if (R.inf) return '';
  const p = S.players[s];
  if (R.carry || (s === S.cur && !S.ending)) { p.energy += n; return `CPU+${n}、`; }
  if (n > 0) p.nextEnergy = (p.nextEnergy ?? 0) + n;
  return `CPU+${n}（次の手番）、`;
}

export function draw(S: Game, s: Seat, n: number) {
  const p = S.players[s];
  for (let i = 0; i < n; i++) {
    if (p.hand.length >= HAND_MAX) return;
    if (!p.drawPile.length) { if (!p.discard.length) return; p.drawPile = shuffle(S, p.discard); p.discard = []; }
    p.hand.push(p.drawPile.pop()!);
  }
}
