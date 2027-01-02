import type { Build, Foe, Game, View, Seat, Action, Piece, Pos, CardId, GameOpts, HandCard, Unit } from './engine.ts';
import { AUTO_ATK, AUTO_STEPS, BOT_MOVES, CARDS, cardCost, anyCpuPower, baseCost, choosesCpu, cpuPaid, BUILD, FOE, TOWER_DMG, LEVELUP_DMG, ZERODAY_DMG, DDOS_DMG, PING_DMG, unitLv, unitAura, unitPower, heroSteps, canIntrude, canSteer, damageTo, dmgCap, hitCap, isLocked, locksHeroes, fallCost, INTRUDE_DMG, autoTargets, enemiesNear, unitAt, pieceAt, isEmpty, foeAt, energyRule, swapDmg, isArmed, isSick, isCaster, canCast, hd, key, neighbors, legalTargets, moveTargets, baseOf, applyAction, copyGame, modeOf, seatCount, seatView, radiusOf, allied, isEnemy, opponentsOf, isOut, rigOwner, killsToward, winnersOf, canSummon, summonTiles, boostersOf, turnsToWork, workEvery, spawnEvery, GUARD_MAX_LV, bootsReady, locksStay, dashReady, movesPerTurn, canStep, nextCpu, killDestroys, steadyWalk, stealable, HERO_MOVES, cpuView, blastPower, blastsAll, blastTargets, evenBalancer, spawnFirst, forkTargets, drainOf, drainsLead, ransomNext, turnLimitOf, dropCount, hasTarget, killTargets, nextDraw } from './engine.ts';
import type { GameMode, EnergyMode } from './engine.ts';

export const CPU_VERSION = 'v95';

export type CpuLevel = 'intro' | 'normal' | 'fair' | 'strong' | 'max';
export const CPU_LEVELS: CpuLevel[] = ['intro', 'normal', 'fair', 'strong', 'max'];
export const CPU_LEVEL_NAMES: Record<CpuLevel, string> = { intro: 'ルーキー', normal: 'ハッカー', fair: 'ホワイトハット', strong: 'ブラックハット', max: 'ウィザード' };
export function cpuLevelStars(level: CpuLevel): string { return '★'.repeat(CPU_LEVELS.indexOf(level) + 1); }
export const DEFAULT_CPU_LEVEL: CpuLevel = 'normal';
export const FIRST_CPU_LEVEL: CpuLevel = 'intro';
export function parseCpuLevel(x: unknown): CpuLevel | null { return CPU_LEVELS.includes(x as CpuLevel) ? (x as CpuLevel) : null; }
export function parseCpuLevels(x: string | null, n: number, fallback: CpuLevel = DEFAULT_CPU_LEVEL): CpuLevel[] {
  const parts = (x ?? '').split(',');
  return Array.from({ length: n }, (_, s) => parseCpuLevel(parts[s]) ?? fallback);
}
export function cpuLevelColumn(levels: CpuLevel[]): string {
  return new Set(levels).size === 1 ? levels[0] : levels.join(',');
}

export const LEVEL_CARDS: Record<CpuLevel, CardId[]> = {
  intro: [],
  normal: [],
  fair: [],
  strong: ['zeroday', 'zeroday'],
  max: ['zeroday', 'zeroday', 'ddos', 'ddos'],
};
export function levelCardKinds(level: CpuLevel): CardId[] { return [...new Set(LEVEL_CARDS[level])]; }
export function cpuGameOpts(cpuSeats: Seat | Seat[], level: CpuLevel | CpuLevel[], mode: GameMode = 'duel', cards?: CardId[]): GameOpts {
  const seats = Array.isArray(cpuSeats) ? cpuSeats : [cpuSeats];
  const extraCards: CardId[][] = Array.from({ length: seatCount(mode) }, (): CardId[] => []);
  for (const s of seats) extraCards[s] = [...(cards ?? LEVEL_CARDS[Array.isArray(level) ? level[s] ?? DEFAULT_CPU_LEVEL : level])];
  return { cpuSeats: seats, extraCards };
}

const UNIT_VALUE: Record<string, number> = { guard: 4, heavy: 2 };
const BUILD_VALUE: Record<string, number> = { base: 0, tower: 3, factory: 0, c2: 0, tarpit: 0, timebomb: 0, hexbomb: 0, balancer: 0, lockout: 0, ransomware: 0 };
const OFF_VALUE: Record<string, number> = { tower: 0, factory: 6, c2: 6, tarpit: 0, timebomb: 0, hexbomb: 0, balancer: 0, lockout: 0, ransomware: 0 };
const MAKE_VALUE = 4;
const MAKE_NEXT = 0.75;
const RIG_VALUE = 5;
const RIG_PULL = 3;
const C2_VALUE = 1.6;
const WORM_VALUE = 8;
const JAM_STEPS = 1;
const LEVEL_VALUE = 2.5;
const KILL_VALUE = 1.2;
const DOOMED = 0.3;
const FOCUS = 0.5;
const STEAL_RISK = 0.2;
const UNLOCK = 0.2;
const THROTTLE_VALUE = 1.5;
const LOCK_TEMPO = 2;
const LOCK_CORE = 0.5;
const LOCK_CATCH = 0.3;
const CRASH_LV = 3;
const PING_LEFT = 6;
const PIT_DELAY = 0.5;
const PIT_CORE = 2;
const PIT_CHAIN = 1.5;
const BLAST_KEEP = 0.85;
const BLAST_STAY = 0.25;
const IDLE_BALANCER = 12;
const LOCK_RISK = 0.2;
const IDLE_LOCKOUT = 12;
const LOCK_FROM = 10;
const LOCKED_CORE = 12;
const LIMIT_REACH = 2;
const LIMIT_BLOW = 5;
const LIMIT_CORE = 8;
const LIMIT_IDLE = 2;
const LIMITED_CORE = 16;
const RANSOM_TURNS = 8;
const RANSOM_KEEP = 0.85;
const RANSOM_HIT = 2;
const RANSOM_HOLD = 1;
const RANSOM_SURE = 20;
const RANSOM_PULL = 1;
const RANSOM_NEAR = 8;
const RANSOM_RACE = 40;
const RACE_HOLD = 0.7;
const RACE_SURE = 4;
const RACE_PULL = 1.5;
const SAVE_CPU = 2;
const MAKER_FAR = 4;
const MAKER_ROAD = 10;
const MAKER_BASE = 22;
const WATCH_NEAR = 6;
const WATCH_BASE = 24;
const ENERGY_VALUE = 0.5;
const SAVED_VALUE: [number, number][] = [[3, 2.5], [6, 1.8], [Infinity, 0.3]];
const HAND_VALUE = [1, 0.4, 0];
const KILL_KEEP = 20;
const OVERCLOCK_KEEP = 2;
const FRESH_VALUE = 0.8;
const STEP_RISK = 1;
const MIN_GAIN = 0.05;

interface Weights { myCore: number; oppCore: number; approach: number; coreGuard: number }
interface Profile { w: Weights; width: number; depth: number; budget: number; blunder: number; lethal: boolean }
const BASE_WEIGHTS: Weights = { myCore: 3, oppCore: 4, approach: 0.4, coreGuard: 0.75 };
const EXPERT: Profile = { w: { myCore: 3, oppCore: 8, approach: 0.6, coreGuard: 1.5 }, width: 3, depth: 4, budget: 500, blunder: 0, lethal: true };
const LEVELS: Record<CpuLevel, Profile> = {
  intro: { w: { myCore: 3, oppCore: 1.5, approach: 0.05, coreGuard: 0.75 }, width: 2, depth: 2, budget: 300, blunder: 0.3, lethal: false },
  normal: { w: BASE_WEIGHTS, width: 2, depth: 2, budget: 300, blunder: 0, lethal: true },
  fair: { w: { myCore: 3, oppCore: 2, approach: 0.1, coreGuard: 0.75 }, width: 5, depth: 3, budget: 500, blunder: 0, lethal: true },
  strong: EXPERT,
  max: EXPERT,
};

export interface Aim { aim?: Seat }
export function chooseAction(V: View & Aim, failed: Set<string> = new Set(), level: CpuLevel = DEFAULT_CPU_LEVEL): Action | null {
  if (V.result || V.cur !== V.you) return null;
  V = cpuView(V);
  if (V.you === CANON_SEAT) return chooseCanon(V, failed, level);
  const { map, seat } = seatView(modeOf(V), V.you);
  const a = chooseCanon(transformView(V, map, seat), new Set([...failed].map((x) => JSON.stringify(transformAction(JSON.parse(x), map)))), level);
  return a && transformAction(a, map);
}

export function chooseActionSafe(V: View, failed: Set<string>, level: CpuLevel): Action | null {
  try {
    return chooseAction(V, failed, level);
  } catch (e) {
    console.error('コンピュータが手を選べないので手番を終えます', e);
    return { type: 'end' };
  }
}

function chooseCanon(V: View, failed: Set<string>, level: CpuLevel): Action | null {
  const me = V.you;
  const prof = LEVELS[level] ?? LEVELS[DEFAULT_CPU_LEVEL];
  const base = simBase(V);
  if (prof.lethal) {
    const win = findWin(base, me, failed);
    if (win) return win;
  }
  const firsts = plan(base, me, prof, failed);
  if (!firsts.length) return endTurn(base, me);
  if (prof.blunder && firsts.length && rng(base) < prof.blunder) {
    const worse = firsts.slice(1).filter((x) => x.v > firsts[0].v - 8);
    const pick = Math.floor(rng(base, 1) * (worse.length + 1));
    return pick < worse.length ? worse[pick].action : endTurn(base, me);
  }
  return firsts[0].action;
}

const NEEDS: Partial<Record<CardId, (S: Game, me: Seat) => boolean>> = {
  kill: (S, me) => killTargets(S, me).length > 0,
  root: (S, me) => [...S.units, ...S.builds].some((e) => isEnemy(S, me, e.owner) && stealable(S, e)),
  downgrade: (S, me) => topFoeLv(S, me) > 1,
  escalate: (S, me) => topFoeLv(S, me) > Math.max(1, ...S.units.filter((u) => u.owner === me && canSteer(u)).map(unitLv)),
};
const topFoeLv = (S: Game, me: Seat): number => Math.max(0, ...S.units.filter((u) => isEnemy(S, me, u.owner) && canSteer(u)).map(unitLv));
function endTurn(S: View, me: Seat): Action {
  const n = dropCount(S, me), hand = S.players[me].hand, seen: Record<string, number> = {};
  if (!n) return { type: 'end' };
  const dead = (c: HandCard) => NEEDS[c.id]?.(S, me) === false, idle = (c: HandCard) => dead(c) || !hasTarget(S, me, c);
  const rank = new Map(hand.map((c) => { const again = seen[c.id] = (seen[c.id] ?? 0) + 1; return [c.uid, 1000 * Number(dead(c)) + 100 * Number(idle(c)) + 10 * Number(again > 1) + cardCost(S, me, c.id)]; }));
  return { type: 'end', discard: hand.map((c) => c.uid).sort((a, b) => rank.get(b)! - rank.get(a)!).slice(0, n) };
}

const CANON_SEAT: Seat = 0;
const flip = (p: Pos): Pos => ({ q: -p.q || 0, r: -p.r || 0 });
const flipSeat = (s: Seat) => 1 - s;

function transformView(V: View & Aim, map: (p: Pos) => Pos, seat: (x: Seat) => Seat): View {
  const S = (x: Seat | null): Seat | null => (x === null ? null : seat(x));
  const at = (k: string) => { const [q, r] = k.split(',').map(Number), m = map({ q, r }); return m.q + ',' + m.r; };
  const terrain: Game['terrain'] = {}, rigs: Game['rigs'] = {};
  for (const [k, t] of Object.entries(V.terrain)) terrain[at(k)] = t;
  for (const [k, x] of Object.entries(V.rigs)) rigs[at(k)] = seat(x);
  const piece = <T extends Piece>(x: T): T => {
    const y = { ...x, ...map(x), owner: S(x.owner) } as T;
    if (x.target !== undefined) y.target = seat(x.target);
    if (x.firstTarget !== undefined) y.firstTarget = seat(x.firstTarget);
    if (x.safe !== undefined) y.safe = seat(x.safe);
    const it = x.intent;
    if (it) y.intent = it.type === 'attack' || it.type === 'move' ? { ...it, ...map(it) }
      : it.type === 'nest' ? { ...it, target: seat(it.target), tile: it.tile && map(it.tile) } : { ...it };
    return y;
  };
  const players: View['players'] = [];
  V.players.forEach((p, x) => { players[seat(x)] = p; });
  return {
    ...V,
    you: seat(V.you),
    cur: seat(V.cur),
    ...(V.aim !== undefined ? { aim: seat(V.aim) } : {}),
    first: seat(V.first),
    terrain,
    rigs,
    players,
    units: V.units.map(piece),
    builds: V.builds.map(piece),
    foes: V.foes.map(piece),
    logs: [],
    fx: [],
    ...(V.resigned ? { resigned: V.resigned.map(seat) } : {}),
    ...(V.fallen ? { fallen: V.fallen.map((x) => ({ seat: seat(x.seat), turn: x.turn, by: S(x.by), base: piece(x.base) })) } : {}),
    result: V.result && {
      ...V.result, winner: S(V.result.winner),
      ...(V.result.lost !== undefined ? { lost: seat(V.result.lost) } : {}),
      ...(V.result.by !== undefined ? { by: S(V.result.by) } : {}),
    },
  };
}
function transformAction(a: Action, map: (p: Pos) => Pos): Action {
  if (a.type === 'play') return { ...a, targets: a.targets.map(map) };
  if (a.type === 'move') return { ...a, from: map(a.from), to: map(a.to) };
  if (a.type === 'summon') return { ...a, to: map(a.to) };
  return a;
}

export function mirrorView(V: View): View { return transformView(V, flip, flipSeat); }

export function mirrorAction(a: Action): Action { return transformAction(a, flip); }

function simBase(V: View): View {
  const S = structuredClone(V);
  S.logs = [];
  S.fx = [];
  const byTile = (a: Pos, b: Pos) => a.r - b.r || a.q - b.q;
  S.units.sort(byTile);
  S.builds.sort(byTile);
  S.foes.sort(byTile);
  const p = S.players[S.you];
  p.drawPile = Array.from({ length: p.drawCount! }, () => ({ uid: -1, id: 'supply' as const }));
  return S;
}

const tilePicky = (kind: string): boolean => !!(BUILD[kind].makes || BUILD[kind].worms || BUILD[kind].watch);
function tileValue(S: Game, me: Seat, kind: string, t: Pos): number {
  if (!tilePicky(kind)) return 0;
  if (BUILD[kind].watch) return WATCH_BASE - WATCH_NEAR * pathDist(S, targetBase(S, me), t);
  const base = baseOf(S, me), far = pathDist(S, base, t);
  const road = S.units.some((u) => isEnemy(S, me, u.owner) && canSteer(u) && hd(u, t) + far <= pathDist(S, base, u));
  return MAKER_FAR * far - MAKER_BASE - (road ? MAKER_ROAD : 0);
}
const tilesValue = (S: Game, me: Seat): number => (S.result ? 0 : S.builds.reduce((n, b) => n + (b.owner === me ? tileValue(S, me, b.kind, b) : 0), 0));
function bestTiles(S: Game, me: Seat, w: Weights, actions: Action[]): Action[] {
  const aimed = (id: CardId) => !!BUILD[id].blasts && (blastsAll(S) || BUILD[id].blasts.range === 'lines');
  const kinds = new Map(S.players[me].hand.filter((c) => BUILD[c.id] && (tilePicky(c.id) || aimed(c.id) || BUILD[c.id].drains)).map((c) => [c.uid, c.id]));
  if (!kinds.size) return actions;
  const best = new Map<string, { a: Action; v: number }>();
  for (const a of actions) {
    if (a.type !== 'play' || !kinds.has(a.card)) continue;
    const id = kinds.get(a.card)!, kind = id as Build['kind'], t = a.targets[0];
    const b: Build = { id: 0, owner: me, kind, ...t, hp: BUILD[id].hp!, maxHp: BUILD[id].hp! }, near = evenBalancer(S) ? boostersOf(S, b) : [], fast = near.length > 0;
    const v = aimed(id) ? bombValue(S, me, w, targetBase(S, me), { ...b, spawn: fast ? 1 : spawnFirst(S, kind) }) : BUILD[id].drains ? ransomTile(S, me, t) : tileValue(S, me, id, t);
    const slot = `${a.card}${fast && (BUILD[id].makes || BUILD[id].worms) ? (near.some((x) => hd(x, t) === 1) ? '+' : '++') : ''}`, top = best.get(slot);
    if (!top || v > top.v) best.set(slot, { a, v });
  }
  const keep = new Set([...best.values()].map((x) => x.a));
  return actions.filter((a) => a.type !== 'play' || !kinds.has(a.card) || keep.has(a));
}

const ransomTile = (S: Game, me: Seat, t: Pos): number => Math.min(...S.units.filter((u) => isEnemy(S, me, u.owner) && canSteer(u)).map((u) => hd(u, t)), FAR) * 2 + Math.min(...enemyBases(S, me).map((b) => hd(b, t)));
const held = (S: Game, me: Seat, id: CardId) => S.players[me].hand.filter((c) => c.id === id).length;
const moveScore = (S: Game, me: Seat, w: Weights) => evaluate(S, me, w) + (killDestroys(S) && held(S, me, 'kill') ? KILL_KEEP : 0) + OVERCLOCK_KEEP * held(S, me, 'overclock') + tilesValue(S, me) + saveValue(S, me);

interface Node { S: Game; first: Action | null; v: number }
function plan(base: Game, me: Seat, prof: Profile, failed: Set<string>) {
  const now = moveScore(base, me, prof.w);
  const bestByFirst = new Map<string, { action: Action; v: number }>();
  const seen = new Set<string>();
  let beam: Node[] = [{ S: base, first: null, v: now }];
  let sims = 0;
  const more = movesPerTurn(base) - 1, depth = prof.depth + more, width = prof.width + more;
  for (let d = 0; d < depth && beam.length && sims < prof.budget; d++) {
    const next: Node[] = [];
    for (const node of beam) {
      if (node.S.result) continue;
      const open = candidates(node.S, me, lessCpu).filter((a) => node.first || !failed.has(JSON.stringify(a)));
      for (const action of bestTiles(node.S, me, prof.w, open)) {
        if (sims >= prof.budget) break;
        if (idlePlay(node.S, me, action)) continue;
        const S = copyGame(node.S);
        if (!applyAction(S, me, action).ok) continue;
        sims++;
        const sig = signature(S, base.uid);
        if (seen.has(sig)) continue;
        seen.add(sig);
        next.push({ S, first: node.first ?? action, v: moveScore(S, me, prof.w) });
      }
    }
    next.sort((a, b) => b.v - a.v);
    beam = next.slice(0, width);
    const scored = d === 0 ? next : beam;
    for (const n of scored) {
      const k = JSON.stringify(n.first);
      const cur = bestByFirst.get(k);
      if (!cur || n.v > cur.v) bestByFirst.set(k, { action: n.first!, v: n.v });
    }
  }
  for (const n of forkRuns(base, me, prof.w, failed)) {
    const k = JSON.stringify(n.action), cur = bestByFirst.get(k);
    if (!cur || n.v > cur.v) bestByFirst.set(k, n);
  }
  return [...bestByFirst.values()].filter((x) => x.v - now > MIN_GAIN).sort((a, b) => b.v - a.v);
}

const FORK_SIMS = 150;
function forkRuns(base: Game, me: Seat, w: Weights, failed: Set<string>): { action: Action; v: number }[] {
  const out: { action: Action; v: number }[] = [], seen = new Set<string>();
  if (!held(base, me, 'forkbomb') || cardCost(base, me, 'forkbomb') > base.players[me].energy) return out;
  let sims = 0;
  const after = (S: Game, a: Action): Game | null => { const T = copyGame(S); return sims++ < FORK_SIMS && applyAction(T, me, a).ok ? T : null; };
  for (let front: { S: Game; first: Action | null }[] = [{ S: base, first: null }]; front.length && sims < FORK_SIMS;) {
    const next: typeof front = [];
    for (const { S, first } of front) for (const a of candidates(S, me)) {
      const bomb = a.type === 'play' && S.players[me].hand.find((c) => c.uid === a.card)!.id === 'forkbomb';
      if (!(bomb ? !idlePlay(S, me, a) : a.type === 'move') || (!first && failed.has(JSON.stringify(a)))) continue;
      const T = after(S, a), sig = T && !bomb ? signature(T, base.uid) : '';
      if (!T || T.result || seen.has(sig)) continue;
      if (!bomb) { seen.add(sig); next.push({ S: T, first: first ?? a }); continue; }
      const goal = targetBase(T, me), to = canSummon(T, me) ? summonTiles(T, me).sort((x, y) => pathDist(T, goal, x) - pathDist(T, goal, y))[0] : undefined;
      const up = to && after(T, { type: 'summon', to });
      out.push({ action: first ?? a, v: Math.max(moveScore(T, me, w), up ? moveScore(up, me, w) : -Infinity) });
    }
    front = next;
  }
  return out;
}

const WIN_DEPTH = 4;
const WIN_BUDGET = 400;

function findWin(base: Game, me: Seat, failed: Set<string>): Action | null {
  if (maxCoreDamage(base, me) < Math.min(...enemyBases(base, me).map((b) => b.hp - foeRunners(base, me).reduce((n, u) => n + (u.owner === b.owner ? fallCost(base, u) : 0), 0)))) return null;
  const seen = new Set<string>();
  let front: { S: Game; first: Action | null }[] = [{ S: base, first: null }];
  let sims = 0;
  const depth = WIN_DEPTH + 2 * held(base, me, 'overclock');
  for (let d = 0; d < depth && front.length; d++) {
    const next: typeof front = [];
    for (const node of front) {
      for (const action of candidates(node.S, me)) {
        if (!mayWin(node.S, me, action)) continue;
        if (sims >= WIN_BUDGET) return null;
        if (!node.first && failed.has(JSON.stringify(action))) continue;
        const S = copyGame(node.S);
        if (!applyAction(S, me, action).ok) continue;
        sims++;
        const first = node.first ?? action;
        if (S.result) {
          if (winnersOf(S, S.result).includes(me)) return first;
          continue;
        }
        if ((S.fallen?.length ?? 0) > (base.fallen?.length ?? 0)) return first;
        if (d === depth - 1 || !isWinStep(node.S, S, me)) continue;
        const sig = signature(S, base.uid);
        if (seen.has(sig)) continue;
        seen.add(sig);
        next.push({ S, first });
      }
    }
    front = next;
  }
  return null;
}

function coreDmg(S: Game): Partial<Record<CardId, number>> {
  const R = energyRule(S);
  return { jab: R.jab, twin: 6, sweep: 2, shove: R.shove + R.shoveBlocked, lunge: R.lunge, pot: 3, pierce: 3, levelup: LEVELUP_DMG, swap: swapDmg(S), zeroday: ZERODAY_DMG, ddos: DDOS_DMG, zeroshot: ZERODAY_DMG, ping: PING_DMG };
}
function maxCoreDamage(S: Game, me: Seat): number {
  const p = S.players[me], dmg = coreDmg(S);
  const energy = p.energy + 2 * p.hand.filter((c) => c.id === 'oil').length;
  const best = new Array<number>(energy + 1).fill(0);
  for (const c of p.hand) {
    const d = dmg[c.id], cost = cardCost(S, me, c.id);
    if (!d) continue;
    for (let e = energy; e >= cost; e--) best[e] = Math.max(best[e], best[e - cost] + d);
  }
  return p.hand.some((c) => c.id === 'brute') ? Math.max(...best.map((d, e) => d + anyCpuPower('brute', energy - e))) : best[energy];
}

const NO_WIN_CARDS = new Set<CardId>(['heavy', 'tower', 'heal', 'supply', 'root', 'kill', 'factory', 'c2', 'escalate', 'restore', 'throttle', 'tarpit', 'timebomb', 'hexbomb', 'balancer', 'downgrade', 'bluescreen', 'lockout', 'forkbomb', 'ransomware']);
const BOOT_REACH = 5;
const foeRunners = (S: Game, me: Seat): Unit[] => S.units.filter((u) => isEnemy(S, me, u.owner) && fallCost(S, u) > 0);
function mayWin(S: Game, me: Seat, action: Action): boolean {
  if (action.type === 'play') {
    const id = S.players[me].hand.find((c) => c.uid === action.card)!.id;
    if (id === 'ping') return [...enemyBases(S, me), ...foeRunners(S, me)].some((e) => hd(e, action.targets[0]) === 0);
    return !NO_WIN_CARDS.has(id) || (id === 'kill' && enemyBases(S, me).some((b) => dmgCap(S, b) < Infinity)) || ((id === 'bluescreen' || id === 'forkbomb') && foeRunners(S, me).length > 0);
  }
  if (action.type === 'move') return [...enemyBases(S, me), ...foeRunners(S, me)].some((b) => hd(action.to, b) < hd(action.from, b));
  if (action.type === 'summon') return bootsReady(S) && enemyBases(S, me).some((b) => hd(action.to, b) <= BOOT_REACH);
  return false;
}

function isWinStep(A: Game, B: Game, me: Seat): boolean {
  if (enemyBases(B, me).some((b) => b.hp < baseOf(A, b.owner).hp || dmgCap(B, b) > dmgCap(A, baseOf(A, b.owner)))) return true;
  const tA = targetBase(A, me), tB = targetBase(B, me);
  const pA = A.players[me], pB = B.players[me];
  if (pB.energy > pA.energy) return true;
  const mine = (S: Game) => S.units.filter((u) => u.owner === me && canCast(S, u));
  const sum = (S: Game, f: (u: Piece & { moves: number }) => number) => mine(S).reduce((n, u) => n + f(u), 0);
  const was = foeRunners(A, me);
  if (foeRunners(B, me).some((e) => { const o = was.find((x) => x.id === e.id); return !!o && (e.hp < o.hp || sum(B, (u) => hd(u, e)) < sum(A, (u) => hd(u, o))); })) return true;
  if (sum(B, (u) => u.moves) > sum(A, (u) => u.moves)) return true;
  return sum(B, (u) => hd(u, tB)) < sum(A, (u) => hd(u, tA));
}

function signature(S: Game, born: number) {
  const p = S.players[S.cur];
  return [p.energy, p.summons ?? 0, p.hand.map((c) => c.id).sort().join(','), Object.keys(S.rigs).sort().map((k) => `${k}=${S.rigs[k]}`).join(' '), ...S.units.map((u) => `${u.id}:${u.owner}:${u.q},${u.r},${u.hp},${u.moves},${u.lv ?? 1},${u.kills ?? 0},${u.again ?? 0},${u.sick ? 1 : 0}${u.auto ? 'a' : ''}${u.dashed ? 'd' : ''}${u.throttled ? 't' : ''}${u.stuck ? 's' : ''}${u.safe ?? ''}`), ...S.builds.map((b) => `${b.id}:${b.owner}:${b.id < born ? key(b) : ''}:${b.hp},${b.off ?? 0},${b.safe ?? ''},${boostersOf(S, b).length},${b.spawn ?? ''}${BUILD[b.kind].caps ? `k${keptBy(S, b).map((e) => e.id).join('.')}` : BUILD[b.kind].boosts ? `w${blockedBy(S, b)}` : ''}`), ...S.foes.map((f) => `${f.id}:${f.owner ?? ''}:${f.target ?? ''}:${f.q},${f.r},${f.hp}`)].join('|');
}

function rng(V: View, salt = 0) {
  const p = V.players[V.you];
  const s = [salt, V.turn, p.energy, ...p.hand.map((c) => c.uid), ...V.units.map((u) => `${u.q},${u.r},${u.hp}`)].join('|');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) / 4294967296;
}

export function candidates(S: Game, me: Seat, less: typeof lessCpu = () => []) {
  const out: Action[] = [];
  const p = S.players[me];
  const seen = new Set<string>();
  for (const c of p.hand) {
    if (seen.has(c.id) || cardCost(S, me, c.id) > p.energy) continue;
    seen.add(c.id);
    const n = CARDS[c.id].steps.length;
    const walk = (args: Pos[]) => {
      if (args.length === n) {
        out.push({ type: 'play', card: c.uid, targets: args });
        for (const cpu of less(S, me, c.id, args)) out.push({ type: 'play', card: c.uid, targets: args, cpu });
        return;
      }
      for (const t of legalTargets(S, me, c.uid, args)) walk([...args, { q: t.q, r: t.r }]);
    };
    walk([]);
  }
  if (canSummon(S, me)) for (const t of summonTiles(S, me)) out.push({ type: 'summon', to: { q: t.q, r: t.r } });
  for (const u of S.units) {
    if (u.owner !== me || !canStep(S, u)) continue;
    for (const t of moveTargets(S, u)) out.push({ type: 'move', from: { q: u.q, r: u.r }, to: { q: t.q, r: t.r } });
  }
  return HOOKS.skip ? out.filter((a) => !HOOKS.skip!(S, me, a)) : out;
}

function lessCpu(S: Game, me: Seat, id: CardId, a: Pos[]): number[] {
  if (!CARDS[id].anyCpu || !choosesCpu(S)) return [];
  const cost = baseCost(S, id), most = cpuPaid(S, me, id, a) / cost;
  return [...new Set([Math.ceil(most / 2), Math.ceil(most / 4)])].filter((n) => n > 0 && n < most).map((n) => n * cost);
}

const pathCache = new WeakMap<Game['terrain'], Map<string, Record<string, number>>>();
const rockCache = new Map<string, Map<string, Record<string, number>>>();
const ROCK_MAPS = 8;
function pathsOf(S: Pick<Game, 'terrain' | 'radius'>): Map<string, Record<string, number>> {
  const id = radiusOf(S) + ' ' + Object.keys(S.terrain).filter((k) => S.terrain[k] === '#').sort().join(' ');
  let paths = rockCache.get(id);
  if (!paths) {
    if (rockCache.size >= ROCK_MAPS) rockCache.delete(rockCache.keys().next().value!);
    rockCache.set(id, (paths = new Map()));
  }
  return paths;
}
export function pathDist(S: Pick<Game, 'terrain' | 'radius'>, tgt: Pos, p: Pos): number {
  let byTgt = pathCache.get(S.terrain);
  if (!byTgt) pathCache.set(S.terrain, (byTgt = pathsOf(S)));
  const tk = tgt.q + ',' + tgt.r;
  let d = byTgt.get(tk);
  if (!d) {
    d = { [tk]: 0 };
    let front: Pos[] = [tgt];
    while (front.length) {
      const nx: Pos[] = [];
      for (const c of front) for (const t of neighbors(c, radiusOf(S))) {
        const k = t.q + ',' + t.r;
        if (k in d || S.terrain[k] === '#') continue;
        d[k] = d[c.q + ',' + c.r] + 1; nx.push(t);
      }
      front = nx;
    }
    byTgt.set(tk, d);
  }
  return d[p.q + ',' + p.r] ?? hd(p, tgt);
}

const pitsAgainst = (S: Game, s: Seat): Build[] => S.builds.filter((b) => BUILD[b.kind].stops && !allied(S, b.owner, s));
const pitCache = new WeakMap<Game['terrain'], Map<string, Record<string, number>>>();
type PitStep = (n: number, from: boolean, to: boolean) => number;
function pitWalk(S: Game, name: string, step: PitStep, p: Pos, pits: Pos[], walls: Pos[]): Record<string, number> {
  let of = pitCache.get(S.terrain);
  if (!of) pitCache.set(S.terrain, (of = new Map()));
  const id = name + [p, ...pits].map((t) => t.q + ',' + t.r).join(' ');
  let d = of.get(id);
  if (d) return d;
  const shut = new Set(walls.map(key)), sticky = (t: Pos) => pits.some((b) => hd(b, t) === 1);
  d = { [key(p)]: 0 };
  const front: Pos[][] = [[p]];
  for (let n = 0; n < front.length; n++) for (const c of front[n] ?? []) {
    if (d[key(c)] !== n) continue;
    const from = sticky(c);
    for (const t of neighbors(c, radiusOf(S))) {
      const k = key(t);
      if (S.terrain[k] === '#' || shut.has(k)) continue;
      const at = step(n, from, sticky(t));
      if (at >= (d[k] ?? Infinity)) continue;
      d[k] = at;
      (front[at] ??= []).push(t);
    }
  }
  of.set(id, d);
  return d;
}
const FAR = 999;
const beside = (S: Game, d: Record<string, number>, t: Pos): number => Math.min(FAR, ...neighbors(t, radiusOf(S)).map((n) => d[key(n)] || FAR));
const pitDist = (S: Game, p: Pos, pits: Build[]) => pitWalk(S, '', (n, _, to) => (to ? Math.ceil((n + 1) / BOT_MOVES) * BOT_MOVES : n + 1), p, pits, pits);
const pitSteps = (S: Game, x: Pos, t: Pos, pits: Build[]): number => beside(S, pitDist(S, x, pits), t);
function pitLoss(S: Game, x: Pos, t: Pos, pits: Build[]): number {
  if (!pits.length || hd(x, t) <= 1) return 0;
  const walk = (ps: Build[], walls: Build[]) => beside(S, pitWalk(S, walls.length ? '#' : '~', (n, from, to) => n + 2 + (to ? (BOT_MOVES - 1) * (from ? 2 : 1) : 0), x, ps, walls), t);
  const round = walk(pits, pits);
  return ((round < FAR ? round : walk(pits, [])) - walk([], [])) / 2;
}

function jammed(S: Game, tgt: Pos, p: Pos): boolean {
  if (!steadyWalk(S) || hd(p, tgt) <= 1) return false;
  const d = pathDist(S, tgt, p);
  return !neighbors(p, radiusOf(S)).some((t) => pathDist(S, tgt, t) < d && isEmpty(S, t));
}

const OTHER_CORE = 0.3;
const FALLEN_VALUE = 100;
const LONG_SURVIVAL = { from: 40, approach: 2 };
const HERO_APPROACH = 3;
const TEAM_LOW_CORE = 0.2;
function enemyBases(S: Game, me: Seat) { return opponentsOf(S, me).map((x) => baseOf(S, x)); }
function targetBase(S: Game & Aim, me: Seat) {
  if (S.aim !== undefined && !isOut(S, S.aim)) return baseOf(S, S.aim);
  const bases = enemyBases(S, me);
  if (bases.length === 1) return bases[0];
  const mine = baseOf(S, me);
  return bases.map((b) => ({ b, d: pathDist(S, b, mine) })).sort((x, y) => x.d - y.d)[0].b;
}

function spawnRoom(S: Game, b: Build): number {
  return Math.max(0.5, neighbors(b, radiusOf(S)).filter((t) => isEmpty(S, t) || unitAt(S, t)?.auto || foeAt(S, t)?.kind === 'rat').length);
}
const waveValue = (S: Game, b: Build): number => MAKE_NEXT ** (turnsToWork(S, b) - 1) / (1 - MAKE_NEXT ** workEvery(S, b));
const raiders = (S: Game, b: Build): number => S.units.filter((u) => isEnemy(S, b.owner, u.owner) && hd(u, b) <= (isCaster(S, u) ? movesPerTurn(S) + 2 : u.auto ? 1 + AUTO_STEPS : 0)).length;
function makerValue(S: Game, b: Build): number {
  const foes = raiders(S, b);
  return (MAKE_VALUE * waveValue(S, b) * spawnRoom(S, b) * (0.5 + (0.5 * b.hp) / b.maxHp)) / (1 + 0.5 * foes);
}

function c2Value(S: Game, b: Build): number {
  const foes = raiders(S, b);
  return (C2_VALUE * waveValue(S, b) * spawnRoom(S, b) * (0.4 + (0.6 * b.hp) / b.maxHp)) / (1 + 0.5 * foes);
}
const AUTO_HIT_VALUE = 1;
const INTRUDE_KILL = 100;
const ENEMY_AUTO = 0.4;
function autoPrey(S: Game, u: Unit): Piece | undefined {
  const foes = [...S.units, ...S.builds, ...S.foes].filter((x) => isEnemy(S, u.owner, x.owner)), weak = (xs: Piece[]) => xs.sort((a, b) => a.hp - b.hp)[0];
  const touch = foes.filter((e) => hd(e, u) === 1);
  if (touch.length) return weak(touch);
  const bots = foes.filter((e) => UNIT_VALUE[e.kind] !== undefined);
  return weak((bots.length ? bots : foes.filter((e) => e.kind === 'base')).filter((e) => hd(e, u) === 1 + AUTO_STEPS && !jammed(S, e, u)));
}
function wormValue(S: Game, f: Foe): number {
  const b = baseOf(S, f.target!);
  return (WORM_VALUE * f.hp) / f.maxHp / (1 + 0.15 * Math.max(0, pathDist(S, b, f) - 1 + (jammed(S, b, f) ? JAM_STEPS : 0)));
}

function rigValue(S: Game, me: Seat): number {
  let v = 0;
  const left: Pos[] = [];
  for (const k in S.terrain) {
    if (S.terrain[k] !== '$') continue;
    const [q, r] = k.split(',').map(Number), o = rigOwner(S, { q, r });
    if (allied(S, me, o)) { v += RIG_VALUE; continue; }
    if (o !== null) v -= RIG_VALUE;
    left.push({ q, r });
  }
  if (left.length) for (const u of S.units) if (u.owner === me && canSteer(u)) v += RIG_PULL / Math.max(1, Math.min(...left.map((p) => pathDist(S, p, u))));
  return v;
}
function energyValue(S: Game, n: number): number {
  if (!energyRule(S).carry) return ENERGY_VALUE * n;
  let v = 0, from = 0;
  for (const [to, x] of SAVED_VALUE) { v += x * Math.max(0, Math.min(n, to) - from); from = to; }
  return v;
}

const growthValue = (u: Unit): number => { const lv = unitLv(u); return LEVEL_VALUE * Math.max(0, lv - 1) + (lv < GUARD_MAX_LV ? KILL_VALUE * killsToward(u) : 0); };

function mayRoot(S: Game, x: Seat, extra = 0): boolean {
  const p = S.players[x];
  return !p.discard.some((c) => c.id === 'root') && (!energyRule(S).carry || p.energy + nextCpu(S, x) >= cardCost(S, x, 'root') + extra);
}
const rootReach = (S: Game, u: Unit): number => (!canSteer(u) || isLocked(S, u) ? 1 : dashReady(S) && mayRoot(S, u.owner, energyRule(S).dash) ? 3 : 1 + movesPerTurn(S));
function stealTargets(S: Game, me: Seat): Piece[] {
  const thieves = S.units.filter((u) => isEnemy(S, me, u.owner) && isCaster(S, u) && mayRoot(S, u.owner));
  if (!thieves.length) return [];
  const reach = thieves.map((u) => [u, rootReach(S, u)] as const);
  return [...S.units, ...S.builds].filter((e) => e.owner === me && stealable(S, e) && reach.some(([u, n]) => hd(u, e) <= n));
}
function stealLoss(S: Game, e: Piece): number {
  if (BUILD[e.kind]?.drains) return 0;
  if (UNIT_VALUE[e.kind] !== undefined) return 2 * (UNIT_VALUE[e.kind] + growthValue(e as Unit) + e.hp);
  return 2 * (BUILD_VALUE[e.kind] + 0.5 * e.hp + (BUILD[e.kind].makes ? makerValue(S, e as Build) : BUILD[e.kind].worms ? c2Value(S, e as Build) : 0));
}
function guardValue(S: Game, me: Seat): number {
  const near = [...S.units, ...S.builds].some((e) => e.owner === me && e.safe !== undefined) ? stealTargets(S, me) : [];
  const worst = (es: Piece[]) => Math.max(0, ...es.map((e) => stealLoss(S, e)));
  return near.length ? STEAL_RISK * (worst(near) - worst(near.filter((e) => e.safe === undefined))) : 0;
}
function lockedValue(S: Game, me: Seat): number {
  if (!locksStay(S)) return 0;
  return -[...S.units, ...S.builds].reduce((n, e) => n + (e.safe !== undefined && isEnemy(S, me, e.owner) ? UNLOCK * stealLoss(S, e) : 0), 0);
}
export function chainPrey(S: Game, x: Unit): number {
  const n = movesPerTurn(S), d = unitPower(S, x) * n;
  return Math.min(HERO_MOVES, enemiesNear(S, x.owner, x, n + 1).filter((e) => e.kind !== 'base' && e.hp <= d).length);
}
const pitDelay = (S: Game, x: Unit, pits: Build[], targets: Build[]): number =>
  targets.reduce((n, b) => n + (hd(x, b) <= 1 ? 0 : (b.kind === 'base' ? PIT_CORE : 1) * Math.min(BOT_MOVES, pitSteps(S, x, b, pits) - pitSteps(S, x, b, []))), 0);
function pitPrey(S: Game, x: Unit, pits: Build[]): number {
  const n = movesPerTurn(S), d = unitPower(S, x) * n, dist = pitDist(S, x, pits), stop = (t: Pos) => pits.some((b) => hd(b, t) === 1);
  let free = 0, held = 0;
  for (const e of enemiesNear(S, x.owner, x, n + 1)) {
    if (e.kind === 'base' || e.hp > d) continue;
    const from = neighbors(e, radiusOf(S)).filter((t) => (dist[t.q + ',' + t.r] ?? FAR) <= n);
    if (from.some((t) => !stop(t))) free++; else if (from.length) held = 1;
  }
  return Math.min(HERO_MOVES, free + held);
}
function pitValue(S: Game, me: Seat): number {
  if (!S.builds.some((b) => BUILD[b.kind].stops)) return 0;
  const targets = S.builds.filter((b) => b.hp > 0 && !BUILD[b.kind].stops && allied(S, me, b.owner));
  let v = 0;
  for (const x of S.units) {
    if (!canSteer(x) || !isEnemy(S, me, x.owner)) continue;
    const pits = pitsAgainst(S, x.owner);
    if (pits.length) v += unitPower(S, x) * (PIT_DELAY * pitDelay(S, x, pits, targets) + PIT_CHAIN * (pitPrey(S, x, []) - pitPrey(S, x, pits)));
  }
  return v;
}
const turnsToBlast = (S: Game, b: Build, x: Seat | null): number => turnsToWork(S, b) - (S.cur === x ? 1 : 0);
function blastOdds(S: Game, b: Build, x: Seat | null): number {
  const left = turnsToBlast(S, b, x);
  return left <= 0 ? 1 : (BLAST_KEEP ** left * (0.4 + (0.6 * b.hp) / b.maxHp)) / (1 + 0.5 * raiders(S, b));
}
const blastStay = (S: Game, b: Build, e: Piece): number => (BUILD[e.kind] || (isLocked(S, e) && turnsToBlast(S, b, e.owner) <= 1) || FOE[e.kind]?.nest || e.kind === 'heavy' || (turnsToBlast(S, b, e.owner) <= 0 && !(allied(S, b.owner, e.owner) && (e.auto || FOE[e.kind]))) ? 1 : BLAST_STAY);
const blastDmg = (S: Game, b: Build, e: Piece): number => Math.min(e.hp, damageTo(S, e, blastPower(S, b.kind)));
function bombValue(S: Game, me: Seat, w: Weights, target: Build, b: Build): number {
  const mine = allied(S, me, b.owner);
  let v = !mine && turnsToBlast(S, b, me) > 0 ? -b.hp : 0, sure = 0;
  for (const e of blastTargets(S, b)) {
    const ours = allied(S, me, e.owner);
    if (!mine && (e.owner === null || (ours && e.kind !== 'base'))) continue;
    const d = blastDmg(S, b, e), dead = d >= e.hp, core = ours ? w.myCore : e.owner === target.owner ? w.oppCore : OTHER_CORE * w.oppCore;
    const worth = e.kind === 'base' ? core * d + (dead ? INTRUDE_KILL : 0)
      : UNIT_VALUE[e.kind] !== undefined ? (e.auto && !ours ? ENEMY_AUTO : 1) * (1.2 * d + (dead ? UNIT_VALUE[e.kind] + growthValue(e as Unit) : 0)) + (dead ? core * fallCost(S, e) : 0)
        : BUILD[e.kind] ? d + (dead ? 0.8 * BUILD_VALUE[e.kind] + (BUILD[e.kind].makes ? makerValue(S, e as Build) : BUILD[e.kind].worms ? c2Value(S, e as Build) : 0) : 0)
          : FOE[e.kind].nest ? 0.5 * d : ours ? (wormValue(S, e as Foe) * d) / e.hp : e.target === me ? 3 * d + (dead ? 8 : 0) : 0;
    const gain = (ours ? -1 : 1) * worth * blastStay(S, b, e);
    sure += gain;
    v += gain * blastOdds(S, b, !mine ? me : ours ? target.owner : e.owner);
    if (e.kind === 'base' && dead && !S.survival) break;
  }
  return mine && sure < 0 ? sure : v;
}
const blastValue = (S: Game, me: Seat, w: Weights, target: Build): number => S.builds.reduce((v, b) => (BUILD[b.kind].blasts ? v + bombValue(S, me, w, target, b) : v), 0);
const blockedBy = (S: Game, b: Build): number => S.builds.filter((x) => x.owner === b.owner && (BUILD[x.kind].makes || BUILD[x.kind].worms) && hd(x, b) === 1).length;
function idleBalancer(S: Game, me: Seat): number {
  const mine = S.builds.filter((b) => b.owner === me && BUILD[b.kind].boosts);
  if (!mine.length) return 0;
  const busy = new Set(S.builds.flatMap((b) => (b.owner === me && b.spawn !== undefined ? boostersOf(S, b).map((x) => x.id) : [])));
  return IDLE_BALANCER * mine.filter((b) => !busy.has(b.id)).length;
}
const keptBy = (S: Game, b: Build): Piece[] => [...S.units, ...S.builds, ...S.foes].filter((e) => e.owner === b.owner && hd(e, b) === 1);
const bruteOf = (S: Game, x: Seat): number => (S.players[x].discard.some((c) => c.id === 'brute') ? 0 : S.players[x].energy + nextCpu(S, x));
function lockoutValue(S: Game, me: Seat, w: Weights, target: Build): number {
  if (!S.builds.some((b) => BUILD[b.kind].caps)) return 0;
  if (locksHeroes(S)) return limitValue(S, me, w, target);
  let v = 0;
  const blow = Math.max(0, ...opponentsOf(S, me).filter((x) => !isOut(S, x)).map((x) => bruteOf(S, x)));
  for (const e of [...S.units, ...S.builds]) {
    if (!allied(S, me, e.owner) || dmgCap(S, e) === Infinity) continue;
    v += LOCK_RISK * (e.kind === 'base' ? w.myCore : 1) * Math.max(0, Math.min(blow, e.hp) - dmgCap(S, e));
  }
  if (S.builds.some((b) => b.owner === me && BUILD[b.kind].caps) && (dmgCap(S, baseOf(S, me)) === Infinity || blow <= LOCK_FROM)) v -= IDLE_LOCKOUT;
  const p = S.players[me];
  if (dmgCap(S, target) < Infinity && [...p.hand, ...p.discard].some((c) => c.id === 'brute')) v -= LOCKED_CORE;
  return v;
}
function limitValue(S: Game, me: Seat, w: Weights, target: Build): number {
  let v = 0;
  for (const b of S.builds) {
    if (!BUILD[b.kind].caps) continue;
    const left = 0.4 + (0.6 * b.hp) / b.maxHp;
    if (b.owner !== me) { if (isEnemy(S, me, b.owner) && b.owner === target.owner && hd(b, target) === 1) v -= LIMITED_CORE * left; continue; }
    const kept = [...S.units, ...S.builds].filter((e) => e.owner === me && hd(e, b) === 1);
    let gain = hd(b, baseOf(S, me)) === 1 ? LIMIT_CORE : 0;
    for (const x of S.units) {
      if (!canSteer(x) || !isEnemy(S, me, x.owner)) continue;
      const blow = Math.max(LIMIT_BLOW, LOCK_RISK * bruteOf(S, x.owner)), reach = LIMIT_REACH + (isLocked(S, x) ? 0 : movesPerTurn(S));
      gain += Math.max(0, ...kept.filter((e) => hd(x, e) <= reach).map((e) => (e.kind === 'base' ? w.myCore : 1) * (Math.min(blow, e.hp) - hitCap(S))));
    }
    v += gain * left - 0.5 * b.hp - LIMIT_IDLE;
  }
  return v;
}
function topCores(S: Game, me: Seat): { mine: number; theirs: number } {
  const top = (mine: boolean) => Math.max(0, ...S.builds.filter((b) => b.kind === 'base' && allied(S, me, b.owner) === mine).map((b) => b.hp));
  return { mine: top(true), theirs: top(false) };
}
function ransomValue(S: Game, me: Seat): number {
  const list = S.builds.filter((b) => drainOf(S, b));
  if (!list.length || S.result) return 0;
  if (!drainsLead(S)) return ransomRace(S, me, list);
  const cores = S.builds.filter((b) => b.kind === 'base' && b.hp > 0).map((b) => ({ hp: b.hp, mine: allied(S, me, b.owner) })), top = topCores(S, me);
  const from = list.map((b) => ({ dmg: drainOf(S, b), mine: allied(S, me, b.owner), full: 0.4 + (0.6 * b.hp) / b.maxHp })), sure = Math.max(-1, Math.min(1, (top.mine - top.theirs) / RANSOM_SURE));
  let v = 0;
  for (const b of list) {
    v -= RANSOM_HOLD * b.hp * sure;
    if (sure > 0 && isEnemy(S, me, b.owner)) for (const u of S.units) if (u.owner === me && canSteer(u)) v += RANSOM_PULL * sure * Math.max(0, RANSOM_NEAR - pathDist(S, b, u));
  }
  const limit = turnLimitOf(S), turns = Math.min(RANSOM_TURNS, limit === null ? Infinity : limit - S.turn);
  for (let t = 0, keep = 1; t < turns; t++, keep *= RANSOM_KEEP) for (const b of from) {
    const most = Math.max(...cores.map((c) => c.hp)), odds = t ? keep * b.full : 1;
    let won = false, lost = false;
    for (const c of cores) {
      if (c.hp !== most) continue;
      c.hp -= b.dmg;
      v += (c.mine ? -1 : 1) * RANSOM_HIT * b.dmg * odds;
      if (c.hp <= 0) { if (c.mine) lost = true; else won = true; }
    }
    if (won || lost) return v + (won && !(lost && (b.mine || S.survival)) ? 1 : -1) * INTRUDE_KILL * odds;
  }
  return v;
}
function coreLead(S: Game, me: Seat): { lead: number; low: number } {
  const hp = (mine: boolean) => Math.min(...S.builds.filter((b) => b.kind === 'base' && b.hp > 0 && allied(S, me, b.owner) === mine).map((b) => b.hp));
  const a = hp(true), b = hp(false);
  return { lead: a - b, low: Math.min(a, b) };
}
function ransomRace(S: Game, me: Seat, list: Build[]): number {
  const { lead, low } = coreLead(S, me), race = RANSOM_RACE * Math.max(-1, Math.min(1, lead / low)), sure = Math.max(-1, Math.min(1, lead / RACE_SURE));
  let v = 0;
  for (const b of list) {
    v += race * (0.4 + (0.6 * b.hp) / b.maxHp) + RACE_HOLD * b.hp * sure;
    if (lead < 0 && isEnemy(S, me, b.owner)) for (const u of S.units) if (u.owner === me && canSteer(u)) v += RACE_PULL * Math.max(0, RANSOM_NEAR - pathDist(S, b, u));
  }
  const next = ransomNext(S);
  if (next.length && isEnemy(S, me, next[0].e.owner) && next[0].e.hp <= next.reduce((n, x) => n + x.dmg, 0)) return v + INTRUDE_KILL;
  return v - (baseOf(S, me).hp <= list.reduce((n, b) => n + drainOf(S, b), 0) ? INTRUDE_KILL : 0);
}
function saveValue(S: Game, me: Seat): number {
  if (S.result) return 0;
  const p = S.players[me];
  return [...p.hand, ...p.discard].some((c) => c.id === 'brute') ? SAVE_CPU * Math.min(p.energy, targetBase(S, me).hp) : 0;
}
function throttleValue(S: Game, me: Seat, w: Weights): number {
  return S.units.reduce((n, x) => n + (x.throttled && isEnemy(S, me, x.owner) ? THROTTLE_VALUE * unitPower(S, x) * chainPrey(S, x) + (isLocked(S, x) ? lockValue(S, me, w, x) : 0) : 0), 0);
}
function lockValue(S: Game, me: Seat, w: Weights, x: Unit): number {
  const reach = movesPerTurn(S) + 1;
  const saved = S.builds.reduce((n, b) => n + (b.kind === 'base' && b.hp > 0 && allied(S, me, b.owner) && hd(x, b) > 1 && hd(x, b) <= reach ? damageTo(S, b, INTRUDE_DMG) : 0), 0);
  const caught = S.units.some((u) => u.owner === me && canSteer(u) && hd(u, x) <= reach);
  return LOCK_TEMPO + LOCK_CORE * w.myCore * saved + (caught ? LOCK_CATCH * (UNIT_VALUE.guard + growthValue(x)) : 0);
}
export const lockMatters = (S: Game, x: Unit): boolean => (locksHeroes(S) ? enemiesNear(S, x.owner, x, movesPerTurn(S) + 1).length : chainPrey(S, x)) > 0;
function idlePlay(S: Game, me: Seat, action: Action): boolean {
  if (action.type !== 'play') return false;
  const id = S.players[me].hand.find((c) => c.uid === action.card)?.id;
  if (id === 'ransomware') { const { mine, theirs } = topCores(S, me); return drainsLead(S) && mine >= theirs; }
  if (id === 'forkbomb') return forkTargets(S, action.targets[0]).every((e) => allied(S, me, e.owner));
  if (id === 'ping') { const e = pieceAt(S, action.targets[0])!, dmg = damageTo(S, e, PING_DMG); return !dmg || (e.kind !== 'base' && e.hp - dmg > PING_LEFT); }
  if (id === 'overclock') return unitAt(S, action.targets[0])!.moves > 0;
  if (id === 'downgrade' || id === 'bluescreen') return unitLv(unitAt(S, action.targets.at(-1)!)!) < CRASH_LV;
  if (id !== 'heal' && id !== 'levelup' && id !== 'throttle') return false;
  const e = pieceAt(S, action.targets[0])!;
  if (id === 'throttle') return !lockMatters(S, e as Unit);
  if (e.hp < e.maxHp) return false;
  return id === 'heal' ? !stealTargets(S, me).includes(e) : unitLv(e) >= GUARD_MAX_LV && !enemiesNear(S, me, e, 1).length;
}

export function evaluate(S: Game, me: Seat, w: Weights = BASE_WEIGHTS) {
  const enemy = (x: Seat | null) => isEnemy(S, me, x);
  if (S.result) return winnersOf(S, S.result).includes(me) ? 10000 : S.result.winner === null ? 0 : -10000;
  const myBase = baseOf(S, me), oppBase = targetBase(S, me);
  let v = w.myCore * myBase.hp - w.oppCore * oppBase.hp;
  for (const b of enemyBases(S, me)) if (b !== oppBase) v -= OTHER_CORE * w.oppCore * b.hp;
  if (S.fallen) v += S.fallen.length * (w.oppCore * myBase.maxHp + FALLEN_VALUE);
  if (modeOf(S) === 'team') for (const b of S.builds) {
    if (b.kind !== 'base' || !allied(S, me, b.owner)) continue;
    if (b.owner !== me) v += w.myCore * b.hp;
    v -= (TEAM_LOW_CORE * (b.maxHp - b.hp) ** 2) / b.maxHp;
  }

  const threat: Record<string, number> = {};
  const limits = S.builds.filter((b) => b.owner === me && BUILD[b.kind].caps);
  const upTo = (t: Pos, d: number): number => (limits.some((b) => hd(b, t) <= 1) ? Math.min(d, hitCap(S)) : d);
  for (const f of S.foes) {
    const it = f.intent;
    if (it && it.type === 'attack' && !allied(S, me, f.owner)) threat[it.q + ',' + it.r] = (threat[it.q + ',' + it.r] || 0) + upTo(it, it.dmg);
  }
  for (const b of S.builds) {
    if (enemy(b.owner) && BUILD[b.kind].watch && isArmed(b)) for (const t of neighbors(b, radiusOf(S))) threat[t.q + ',' + t.r] = (threat[t.q + ',' + t.r] || 0) + upTo(t, TOWER_DMG);
  }
  for (const b of S.builds) {
    if (!enemy(b.owner) || !BUILD[b.kind].blasts) continue;
    for (const e of blastTargets(S, b)) if (e.owner === me && e.kind !== 'base') threat[e.q + ',' + e.r] = (threat[e.q + ',' + e.r] || 0) + blastDmg(S, b, e) * blastOdds(S, b, me) * blastStay(S, b, e);
  }
  const auraThreat: Record<string, number> = {};
  const auraOf = (x: Piece) => (BUILD[x.kind] ? BUILD[x.kind].aura || 0 : unitAura(S, x));
  for (const x of [...S.builds, ...S.units]) {
    if (enemy(x.owner) && auraOf(x)) for (const t of neighbors(x, radiusOf(S))) if (!(canIntrude(x) && hd(t, myBase) === 0)) auraThreat[t.q + ',' + t.r] = (auraThreat[t.q + ',' + t.r] || 0) + upTo(t, auraOf(x));
  }
  if (heroSteps(S)) for (const x of S.units) {
    if (!enemy(x.owner) || !canSteer(x) || isLocked(S, x)) continue;
    const reach = movesPerTurn(S) + 1, d = unitPower(S, x);
    const pits = pitsAgainst(S, x.owner), times = (e: Piece) => (pits.length ? Math.max(0, movesPerTurn(S) + 1 - pitSteps(S, x, e, pits)) : Math.min(movesPerTurn(S), reach + 1 - hd(x, e)));
    for (const e of [...S.units, ...S.builds]) if (e.owner === me && e.kind !== 'base' && hd(x, e) <= reach) auraThreat[e.q + ',' + e.r] = (auraThreat[e.q + ',' + e.r] || 0) + STEP_RISK * upTo(e, d) * times(e);
  }
  for (const e of HOOKS.dread?.(S, me) ?? []) threat[e.q + ',' + e.r] = (threat[e.q + ',' + e.r] || 0) + e.hp;
  for (const x of [...S.builds, ...S.units]) {
    if (x.owner !== me || !auraOf(x) || isSick(x)) continue;
    for (const e of autoTargets(S, x)) if (!(e.kind === 'base' && canIntrude(x))) v += Math.min(auraOf(x), dmgCap(S, e));
  }
  for (const b of S.builds) {
    if (b.kind !== 'base' || b.hp <= 0) continue;
    const mine = allied(S, me, b.owner);
    if (!mine && S.cur !== me) continue;
    const dmg = S.units.reduce((n, u) => n + (canIntrude(u) && hd(u, b) === 1 && (mine ? enemy(u.owner) : u.owner === me && !isSick(u)) ? damageTo(S, b, INTRUDE_DMG) : 0), 0);
    if (!dmg) continue;
    const worth = (mine ? w.myCore : b === oppBase ? w.oppCore : OTHER_CORE * w.oppCore) * Math.min(dmg, b.hp) + (dmg >= b.hp ? INTRUDE_KILL : 0);
    v += mine ? -worth : worth;
  }
  for (const u of S.units) {
    if (!u.auto || (u.owner !== me && !enemy(u.owner)) || (u.owner === me && isSick(u))) continue;
    const e = autoPrey(S, u);
    if (!e) continue;
    if (u.owner === me) v += AUTO_HIT_VALUE * Math.min(AUTO_ATK, e.hp, dmgCap(S, e));
    else if (e.owner === me) threat[e.q + ',' + e.r] = (threat[e.q + ',' + e.r] || 0) + upTo(e, AUTO_ATK);
  }
  const myRats = S.foes.filter((f) => !FOE[f.kind].nest && f.target === me);
  const myUnits = S.units.filter((u) => u.owner === me);

  const pits = pitsAgainst(S, me), long = !!S.survival && S.turn > LONG_SURVIVAL.from, approach = w.approach * (long ? LONG_SURVIVAL.approach : 1), hero = approach * HERO_APPROACH;
  for (const u of S.units) {
    if (u.owner === me) {
      const danger = (threat[u.q + ',' + u.r] || 0) + (auraThreat[u.q + ',' + u.r] || 0);
      if (danger >= u.hp) v -= w.myCore * fallCost(S, u);
      v += Math.max(0, UNIT_VALUE[u.kind] + growthValue(u) * (danger >= u.hp ? DOOMED : 1) + u.hp + (!isSick(u) && !u.auto ? 0.3 * u.moves : 0)
        - 1.2 * danger
        - (canSteer(u) ? hero : approach) * (pathDist(S, oppBase, u) + (canSteer(u) ? pitLoss(S, u, oppBase, pits) : 0)));
    } else if (enemy(u.owner)) {
      v -= (u.auto ? ENEMY_AUTO : 1) * (UNIT_VALUE[u.kind] + growthValue(u) * (1 - FOCUS + (FOCUS * u.hp) / u.maxHp) + 1.2 * u.hp);
    }
  }
  for (const b of S.builds) {
    if (b.kind === 'base' || BUILD[b.kind].blasts || BUILD[b.kind].drains) continue;
    if (BUILD[b.kind].makes) v += b.owner === me ? makerValue(S, b) : enemy(b.owner) ? -makerValue(S, b) : 0;
    if (BUILD[b.kind].worms) v += b.owner === me ? c2Value(S, b) : enemy(b.owner) ? -c2Value(S, b) : 0;
    if (b.owner === me) v += BUILD_VALUE[b.kind] + 0.5 * b.hp - 1.2 * ((threat[b.q + ',' + b.r] || 0) + (auraThreat[b.q + ',' + b.r] || 0));
    else if (enemy(b.owner)) v -= 0.8 * BUILD_VALUE[b.kind] + b.hp - (OFF_VALUE[b.kind] / spawnEvery(S, b.kind)) * (b.off ?? 0);
  }
  {
    for (const x of [...S.units, ...S.builds]) {
      if (!enemy(x.owner) || x.kind === 'base' || BUILD[x.kind]?.drains) continue;
      const d = hd(x, myBase);
      if (d <= 2) v -= w.coreGuard * (d === 1 ? 1 : 0.5) * (4 + x.hp);
    }
  }
  v -= 1.2 * ((threat[myBase.q + ',' + myBase.r] || 0) + (auraThreat[myBase.q + ',' + myBase.r] || 0));
  for (const r of myRats) {
    v -= 8 + 3 * r.hp;
    if (myUnits.length) v -= 0.3 * Math.min(...myUnits.map((u) => hd(u, r)));
  }
  for (const f of S.foes) if (f.owner !== null && allied(S, me, f.owner)) v += wormValue(S, f);
  for (const f of S.foes) if (FOE[f.kind].nest) v -= 0.5 * f.hp;

  v += rigValue(S, me);
  v += guardValue(S, me) + lockedValue(S, me) + throttleValue(S, me, w) + pitValue(S, me) + blastValue(S, me, w, oppBase) - idleBalancer(S, me) + lockoutValue(S, me, w, oppBase) + ransomValue(S, me);
  const p = S.players[me];
  v += handValue(S, me);
  v += energyValue(S, p.energy) + FRESH_VALUE * nextDraw(S, p.hand.length);
  return v;
}

export function handValue(S: Game, me: Seat) {
  let v = 0;
  const copies: Record<string, number> = {};
  for (const c of S.players[me].hand) { const n = copies[c.id] = (copies[c.id] || 0) + 1; v += HAND_VALUE[Math.min(n, HAND_VALUE.length) - 1]; }
  return v;
}

Object.assign(LEVELS, { deep: { ...LEVELS.normal, ...{"width":6,"depth":4,"budget":800} } });
Object.assign(LEVEL_CARDS, { deep: LEVEL_CARDS.normal });

export { lessCpu };
export const HOOKS: { skip: ((S: Game, me: Seat, a: Action) => boolean) | null; dread: ((S: Game, me: Seat) => Piece[]) | null } = { skip: null, dread: null };
