import { towerEnter, towerTick, coreTick, guardTick } from './auto-attack.ts';
import { seatCount, RADIUS, seatMap, key, modeOf, isOut, same, aliveSeats } from './board.ts';
import { autoTick, boomTick, wakeAuto } from './auto-bots.ts';
import { balancerTick, factoryTick, c2Tick, ransomTick, rebootTick, timebombTick } from './builds.ts';
import { baseCost, CARDS, cardCost, cpuPaid } from './cards/index.ts';
import { NEST_HP, NEST_FIRST, NEST_WORMS, NESTS, RIG_CPU, SUMMON_PER_TURN } from './constants.ts';
import { sortDeck, deckOf } from './deck.ts';
import { BUILD } from './defs.ts';
import { newUnit, log, draw, summon, moveTo, trimFx } from './effects.ts';
import { energyRule, ENERGY_RULES, secondCpu } from './energy.ts';
import type { EnergyMode } from './energy.ts';
import { planAll, neutralPhase } from './foes.ts';
import { autoDrop, dropError, startDraw } from './hand.ts';
import { defaultTurnLimit, turnLimitOf } from './limits.ts';
import type { TurnLimit } from './limits.ts';
import { entName, foeAt, unitAt, isSick, isFresh, isLocked, singleIn, ownsBot, canMove, canDash, movesPerTurn, moveTargets, baseOf } from './pieces.ts';
import { coreLeader, finish, leaderBy, limitCore, limitLeader, limitUnitCount } from './result.ts';
import { rigCount } from './rigs.ts';
import { shuffle, rand } from './rng.ts';
import { KEPT_RULES, locksStay, lootWaits, plainLimit, RULE_VERSION } from './rule-version.ts';
import { seatName, seatsInOrder, nextSeat } from './seats.ts';
import { boardOf, DEFAULT_STAGE, nestsOf, STAGES, stageMap, startOf } from './stages.ts';
import type { StageId } from './stages.ts';
import { canSummon, summonTiles } from './targets.ts';
import type { Seat, CardId, GameMode, Game, Player, Action, ActionResult, Pos } from './types.ts';

export interface GameOpts { cpuSeats?: Seat[]; extraCards?: CardId[][]; decks?: (CardId[] | null)[]; stage?: StageId; turnLimit?: TurnLimit | null; coreHp?: number; mode?: GameMode; freeSeats?: Seat[]; capSeats?: Seat[]; survival?: boolean; energyMode?: EnergyMode; nests?: boolean; worms?: boolean; rules?: number }

export function createGame(seed: number, { cpuSeats = [], extraCards = [], decks = [], stage = DEFAULT_STAGE, mode = 'duel', survival = false, turnLimit = defaultTurnLimit(mode, stage, survival), energyMode = 'std', coreHp = ENERGY_RULES[energyMode].coreHp, freeSeats = [], capSeats = [], nests = !!NESTS, worms = !!NEST_WORMS, rules = RULE_VERSION }: GameOpts = {}): Game {
  const n = seatCount(mode), R = energyRule({ ...(energyMode === 'std' ? {} : { energyMode }), rules });
  if (!STAGES[stage].maps[mode]) stage = DEFAULT_STAGE;
  const S: Game = {
    v: 1, seed, rng: seed | 0, uid: 1, turn: 1, cur: 0, first: 0, terrain: {},
    players: [...Array(n).keys()].map((): Player => ({ energy: R.carry ? R.start : 0, hand: [], drawPile: [], discard: [], exhausted: [] })),
    units: [], builds: [], foes: [], logs: [], fx: [], fxN: 0, rigs: {}, stage, turnLimit, rules, result: null,
  };
  const st = stageMap(stage, mode), home = boardOf(stage, mode), start = startOf(stage, mode, rules), nestTiles = nests ? nestsOf(stage, mode, rules) : [];
  if (mode !== 'duel') S.mode = mode;
  if (home.radius !== RADIUS) S.radius = home.radius;
  if (survival && mode === 'ffa') S.survival = true;
  if (energyMode !== 'std') S.energyMode = energyMode;
  if (!nests) S.noNests = true;
  if (!nests || !worms) S.noWorms = true;
  for (const s of freeSeats) S.players[s].free = true;
  for (const s of capSeats) S.players[s].cap = 1;
  for (let s = 0; s < n; s++) {
    const f = seatMap(S, s);
    st.rocks.forEach((p) => { S.terrain[key(f(p))] = '#'; });
    st.ores.forEach((p) => { S.terrain[key(f(p))] = '$'; });
    const b = f(home.base), g = f(start);
    S.builds.push({ id: S.uid++, owner: s, kind: 'base', q: b.q, r: b.r, hp: coreHp, maxHp: coreHp });
    S.units.push(newUnit(S, s, 'guard', g));
    for (const t of nestTiles.map(f).filter((x) => !foeAt(S, x))) S.foes.push({ id: S.uid++, owner: null, kind: 'nest', q: t.q, r: t.r, hp: NEST_HP, maxHp: NEST_HP, timer: NEST_FIRST, spawnIdx: 0, firstTarget: s, intent: null });
    const deck = decks[s], own = deck ? sortDeck(deck) : deckOf(S, cpuSeats.includes(s));
    S.players[s].drawPile = shuffle(S, [...own, ...(extraCards[s] ?? [])].map((id) => ({ uid: S.uid++, id })));
  }
  S.first = S.cur = n === 2 ? (rand(S) < 0.5 ? 0 : 1) : Math.floor(rand(S) * n);
  if (n > 2 && rand(S) < 0.5) S.reverse = true;
  const more = secondCpu(S);
  if (more) S.players[1 - S.first].energy += more;
  log(S, null, `対戦開始。先手は${seatName(S, S.first)}。${more ? `後手は CPU を${more}多く持って始める。` : ''}`);
  planAll(S);
  startTurn(S);
  return S;
}
export function upgradeGame(S: Game): boolean {
  upgradeStartCpu(S);
  const rigs = upgradeRigs(S), makers = upgradeMakers(S);
  let removed = 0;
  for (const p of S.players) {
    for (const pile of ['hand', 'drawPile', 'discard', 'exhausted'] as const) {
      const kept = p[pile].filter((c) => c.id in CARDS);
      removed += p[pile].length - kept.length;
      p[pile] = kept;
    }
  }
  for (const e of [...S.builds, ...S.units]) if (e.card && !(e.card.id in CARDS)) { delete e.card; removed++; }
  for (const l of S.logs) if (l.card && !(l.card in CARDS)) { delete l.card; delete l.n; }
  const changed = removed > 0 || (S.rules !== undefined && S.rules < KEPT_RULES);
  if (!changed) return rigs || makers;
  S.rules = RULE_VERSION;
  if (S.ruleChanged) return true;
  S.ruleChanged = true;
  log(S, null, removed ? `ルールが新しくなったので、今のルールに無いカード${removed}枚を外した。` : 'ルールが新しくなった。この先は新しいルールで続ける。');
  return true;
}

function upgradeRigs(S: Game): boolean {
  if (S.rigs) return false;
  S.rigs = {};
  const old = S.builds.filter((b) => (b.kind as string) === 'mine');
  for (const b of old) { S.terrain[key(b)] = '$'; S.rigs[key(b)] = b.owner; }
  S.builds = S.builds.filter((b) => !old.includes(b));
  const R = ENERGY_RULES[S.energyMode ?? 'std'];
  if (R.carry) S.players.forEach((p, s) => {
    if (s !== S.cur && !isOut(S, s)) p.energy = R.start + (p.nextEnergy ?? 0);
    delete p.nextEnergy;
  });
  return true;
}
function upgradeStartCpu(S: Game) {
  const R = ENERGY_RULES[S.energyMode ?? 'std'];
  if (!R.carry || !S.rigs || S.rules === undefined || S.rules >= KEPT_RULES) return;
  const had = S.rules < 50 ? 3 : 2;
  S.players.forEach((p, s) => { if (p.summons === undefined && !isOut(S, s)) p.energy -= had - R.start; });
}
function upgradeMakers(S: Game): boolean {
  const old = S.builds.filter((b) => BUILD[b.kind]?.makes && b.spawn === undefined);
  for (const b of old) b.spawn = 1;
  return old.length > 0;
}

export function nextCpu(S: Pick<Game, 'players' | 'rigs' | 'energyMode' | 'rules'>, s: Seat): number {
  const p = S.players[s], R = energyRule(S);
  return (p.nextEnergy ?? 0) + (R.carry ? R.regen + RIG_CPU * rigCount(S, s) : 0);
}
function startTurn(S: Game) {
  const s = S.cur, p = S.players[s], R = energyRule(S);
  if (!locksStay(S)) for (const e of [...S.units, ...S.builds]) if (e.safe === s) delete e.safe;
  const rigs = rigCount(S, s), income = RIG_CPU * rigs;
  if (R.carry) p.energy += R.regen + income;
  else p.energy = R.inf ? 0 : R.start + income;
  const carried = p.nextEnergy ?? 0;
  p.energy += carried;
  delete p.nextEnergy;
  p.summons = 0;
  S.units.filter((u) => u.owner === s).forEach((u) => { u.moves = movesPerTurn(S); if (isLocked(S, u)) u.moves = 0; delete u.dashed; });
  draw(S, s, startDraw(S, p.hand.length) + R.rigDraw * rigs);
  log(S, null, `― ${S.turn}手番目 ${seatName(S, s)}${R.inf ? '' : `（CPU ${p.energy}${carried ? `。うち${carried}は前の手番から` : ''}）`}`);
  ransomTick(S, s);
  if (S.result) return;
  if (isOut(S, s)) { S.cur = nextSeat(S, s); startTurn(S); return; }
  balancerTick(S, s);
  timebombTick(S, s);
  if (S.result) return;
  factoryTick(S, s);
  c2Tick(S, s);
  afterChange(S);
  if (!S.result && isOut(S, s)) { S.cur = nextSeat(S, s); startTurn(S); }
}
function wake(S: Game, s: Seat) {
  wakeAuto(S, s);
  for (const e of [...S.units, ...S.builds]) if (e.owner === s) { delete e.sick; delete e.fresh; delete e.chain; delete e.again; delete e.throttled; }
  for (const e of [...S.units, ...S.foes]) delete e.stuck;
}
export function afterChange(S: Game) {
  towerEnter(S);
  boomTick(S);
}

export function applyAction(S: Game, s: Seat, action: Action, opts: { timeout?: boolean } = {}): ActionResult {
  if (S.result) return err('対戦は終わっています。');
  if (!action || typeof action !== 'object') return err('手の形が正しくありません。');
  trimFx(S);
  if (action.type === 'resign') {
    if (modeOf(S) !== 'duel') {
      if (S.resigned?.includes(s)) return err('もうリタイアしています。');
      if (isOut(S, s)) return err('もう脱落しています。');
      (S.resigned ??= []).push(s);
      log(S, s, 'リタイアした。コンピュータが引き継ぐ。');
      return { ok: true };
    }
    log(S, s, 'リタイアした。'); finish(S, 1 - s, 'resign'); return { ok: true };
  }
  if (s !== S.cur) return err('相手の手番です。');
  const p = S.players[s];
  if (action.type === 'play') {
    const c = p.hand.find((h) => h.uid === action.card);
    if (!c) return err('そのカードは手札にありません。');
    const def = CARDS[c.id];
    const cost = cardCost(S, s, c.id);
    if (cost > p.energy) return err('CPUが足りません。');
    const want = def.anyCpu ? action.cpu : undefined, least = baseCost(S, c.id);
    if (want !== undefined && !(Number.isInteger(want) && want >= least && want <= p.energy)) return err(`払う CPU は、${least} から持っている数（${p.energy}）までで選んでください。`);
    const targets = action.targets;
    if (!Array.isArray(targets) || targets.length !== def.steps.length) return err('対象の数が違います。');
    const args: Pos[] = [];
    for (const t of targets) {
      if (!t || !Number.isInteger(t.q) || !Number.isInteger(t.r)) return err('対象のマスが正しくありません。');
      if (!def.steps[args.length](S, s, args).some((x) => same(x, t))) return err('そのマスは選べません。');
      args.push({ q: t.q, r: t.r });
    }
    const had = p.energy, paid = cpuPaid(S, s, c.id, args, want);
    p.energy -= paid;
    p.hand.splice(p.hand.indexOf(c), 1);
    if (!singleIn(S, c.id)) (def.exhaust ? p.exhausted : p.discard).push(c);
    log(S, s, `「${def.name}」を使った${def.anyCpu ? `（CPU ${had} → ${p.energy}）` : ''}。`, c.id, def.anyCpu && paid);
    def.play(S, s, args, c, paid);
    return settle(S, s);
  }
  if (action.type === 'summon') {
    if (!canSummon(S, s)) return err(ownsBot(S, s) ? '自分のランナーが盤にいる間は起動できません。' : (p.summons ?? 0) >= SUMMON_PER_TURN ? 'この手番はもう起動しました。' : 'CPUが足りません。');
    const t = action.to;
    if (!t || !Number.isInteger(t.q) || !Number.isInteger(t.r) || !summonTiles(S, s).some((x) => same(x, t))) return err('そのマスには起動できません。');
    p.energy -= energyRule(S).summon;
    p.summons = (p.summons ?? 0) + 1;
    summon(S, s, 'guard', { q: t.q, r: t.r });
    return settle(S, s);
  }
  if (action.type === 'move') {
    const { from, to } = action;
    const u = from && unitAt(S, from);
    if (!u || u.owner !== s) return err('自分のランナーを選んでください。');
    if (isSick(u)) return err(`待機中の${entName(u)}は動けません。`);
    const dash = u.moves <= 0;
    if (dash && !canDash(S, u)) return err(`この${entName(u)}はもう動けません。`);
    if (!canMove(u)) return err(`${entName(u)}は自分では動けません。`);
    if (u.auto) return err('自爆botは、手番の終わりに自分で動きます。');
    if (!to || !moveTargets(S, u).some((t) => same(t, to))) return err('そのマスへは動けません。');
    if (dash) { p.energy -= energyRule(S).dash; u.dashed = true; } else u.moves--;
    moveTo(S, s, u, to, true);
    return settle(S, s);
  }
  if (action.type === 'end') {
    const drop = action.discard ?? autoDrop(S, s), wrong = dropError(S, s, drop);
    if (wrong) return err(wrong);
    if (opts.timeout) log(S, s, '時間切れで手番が終わった。');
    if (drop.length) {
      const gone = p.hand.filter((c) => drop.includes(c.uid));
      p.hand = p.hand.filter((c) => !drop.includes(c.uid));
      p.discard.push(...gone);
      log(S, s, `${gone.map((c) => `「${CARDS[c.id]?.name ?? c.id}」`).join('')}を捨てた。`);
    }
    endTurn(S, s);
    return { ok: true };
  }
  return err('知らない手です。');
}
function endTurn(S: Game, s: Seat) {
  S.ending = true;
  const blank = S.players[s];
  blank.discard.push(...blank.hand.filter((c) => c.id === 'throttle'));
  blank.hand = blank.hand.filter((c) => c.id !== 'throttle');
  towerTick(S, s);
  if (!S.result) coreTick(S, s);
  if (!S.result) guardTick(S, s);
  if (!S.result) autoTick(S, s);
  if (!S.result) rebootTick(S, s);
  const fresh = new Set(S.units.filter(isFresh).map((u) => u.id));
  if (!lootWaits(S)) wake(S, s);
  afterChange(S);
  neutralPhase(S);
  if (lootWaits(S)) wake(S, s);
  delete S.ending;
  if (S.result) return;
  const limit = turnLimitOf(S);
  const seats = aliveSeats(S);
  if (limit !== null && S.turn >= limit && plainLimit(S)) {
    finish(S, coreLeader(S, seats), 'turn_limit', {}, (x) => [baseOf(S, x).hp]);
    log(S, null, `手番の上限。コアサーバーの耐久 ${seatsInOrder(S).filter((x) => seats.includes(x)).map((x) => `${seatName(S, x)} ${baseOf(S, x).hp}`).join('・')}。`);
    return;
  }
  if (limit !== null && !plainLimit(S) && S.turn > limit - seats.length) (S.limitHp ??= []).push(S.players.map((_, x) => baseOf(S, x).hp));
  if (limit !== null && S.turn >= limit) {
    const byCore = leaderBy(S, seats, (y) => limitCore(S, y));
    finish(S, limitLeader(S, seats, fresh), 'turn_limit', {}, (x) => [limitCore(S, x), limitUnitCount(S, x, fresh)]);
    const shown = seatsInOrder(S).filter((x) => seats.includes(x));
    const units = byCore === null ? `、耐久が並んだのでランナーとbotの数 ${shown.map((x) => `${seatName(S, x)} ${limitUnitCount(S, x, fresh)}`).join('・')}（最後の手番に出たものは数えない）` : '';
    const core = shown.map((x) => `${seatName(S, x)} ${S.limitHp!.map((hp) => hp[x]).join('+')}=${limitCore(S, x)}`).join('・');
    log(S, null, `手番の上限。最後の1巡の手番の終わりごとのコアサーバーの耐久の合計 ${core}${units}。`);
    return;
  }
  S.turn++; S.cur = nextSeat(S, S.cur);
  startTurn(S);
}
function settle(S: Game, s: Seat): ActionResult {
  afterChange(S);
  if (!S.result && isOut(S, s)) endTurn(S, s);
  return { ok: true };
}
const err = (error: string): ActionResult => ({ ok: false, error });
