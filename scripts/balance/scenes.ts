import { parseArgs } from 'node:util';
import { readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import * as Main from '../../src/engine.ts';
import type { CardId, EnergyMode, Fx, GameOpts, Pos, Seat, StageId } from '../../src/engine.ts';
import { buildWatch, idleLoss } from './builds.ts';
import type { BuildLog } from './builds.ts';
import { swapCard } from './check.ts';
import { gameOptsOf, replayRow, rowsOf } from './d1.ts';
import type { GameRow } from './d1.ts';
import { prepareDir, importFrom, removeDir, SET_HELP } from './patch.ts';
import { CPU_VERSION } from '../../src/cpu.ts';
import * as Review from '../../src/review.ts';
import { shareOf } from '../../src/review.ts';
import { recorder } from './stats.ts';
import { countAction, repeats, startOf, watchWaits } from './stuck.ts';
import type { Stuck, Waits } from './stuck.ts';
import type { EngineModule } from './stats.ts';
import { simGame } from './sim.ts';
import type { SimMove } from './sim.ts';
import { parseDeckPair, SAMPLE_DECKS } from './decks.ts';
import { parseCase } from './try.ts';
import { reportPath, writeReport, outHelp } from './report.ts';
import { partOf, playSplit, SHARD_HELP, SHARD_OPTIONS } from './shard.ts';

const REACH = 2;
export const GROWN_LV = Main.HERO_LV;
const CHAIN = 2;
const OPENING_TURNS = 6;
export const EARLY_TURNS = 10, EARLY_LEAD = 33, EARLY_SHARE = shareOf(EARLY_LEAD);
export const BURST_DMG = 15;
export function burstOf(cores: number[][], max: number, score: (s: Seat) => number): { first: number | null; burst: { score: number; left: number } | null; clean: boolean | null } {
  const cut = (d: number) => {
    for (const [i, core] of cores.entries()) {
      const [a, b] = core.map((hp, s) => (i ? cores[i - 1][s] : max) - hp);
      if (Math.max(a, b) >= d) return a === b ? null : { by: a > b ? 1 : 0, i };
    }
    return null;
  };
  const one = cut(1), big = cut(BURST_DMG), last = cores[cores.length - 1], won = [0, 1].find((s) => score(s) === 1);
  return { first: one && score(one.by), burst: big && { score: score(big.by), left: cores.length - 1 - big.i }, clean: won === undefined ? null : last[won] === max };
}
export function earlyWin(shares: number[], won: Seat | null): boolean {
  const ofWinner = shares.map((p) => (won === 0 ? p : 1 - p));
  return won !== null && (shares.length <= EARLY_TURNS || (ofWinner[EARLY_TURNS - 1] >= EARLY_SHARE && ofWinner.slice(EARLY_TURNS).every((p) => p >= 0.5)));
}
export const CHASE_REACH = 2;
export const OFF_TURNS = 3;
export const LONG_RAID = 3;
export const BIG_LV = 6;
export const BOOT_NEAR = 3;
export const DONE_SHARE = 0.1;
export function doneLeft(shares: number[]): number {
  const i = shares.slice(0, -1).findIndex((p) => Math.min(p, 1 - p) <= DONE_SHARE);
  return i < 0 ? 0 : shares.length - 1 - i;
}
const EXAMPLES = 3;

export interface SceneTurn {
  turn: number; seat: Seat; cards: number; boots: number; moves: number; ended: boolean; far: boolean; miss: boolean; noHero: boolean; top: boolean | null; apart?: boolean | null;
  kills: number; ups: number; lost: { seat: Seat; lv: number; how: 'killed' | 'stolen'; full?: boolean }[]; core: number[];
  idle?: Seat[]; poor?: boolean; clung?: Clung | null; raids?: Raid[]; bootDown?: boolean | null; stuck?: Stuck; waits?: Waits; swaps?: { kind: string; burst: boolean }[];
}
export interface Raid { id: number; lv: number; dmg: number }
export interface Clung { chased: boolean; out: 'off' | 'left' | null }
export interface SceneGame { label: string; seed?: number; limit: boolean; first?: number; lead3?: number | null; early?: boolean; back?: number | null; fights?: boolean[]; cuts?: ReturnType<typeof burstOf>; done?: number; scores?: number[]; builds?: BuildLog[]; side?: Seat; turns: SceneTurn[] }

export type ReviewModule = Pick<typeof Review, 'scoreDiff' | 'shareOf'>;

export function watchGame(E: EngineModule, seed: number, opts: GameOpts, moves: (SimMove & { timeout?: boolean })[], label: string, { scoreDiff, shareOf }: ReviewModule = Review): SceneGame {
  const S = E.createGame(seed, opts), rec = recorder(E, S), watch = buildWatch(E, S), turns: SceneTurn[] = [];
  let t: SceneTurn | null = null, seen = 0, lvs = new Map<number, number>(), rivals = new Map<number, { seat: Seat; lv: number; full: boolean }>();
  const heroOf = (s: Seat) => { const us = S.units.filter((u) => u.owner === s && E.canSteer(u)); return us.find((u) => !u.taken) ?? us[0]; };
  const gap = () => { const [a, b] = [heroOf(0), heroOf(1)]; return a && b ? E.hd(a, b) : null; };
  let from: number | null = null, clash = false, lead: Seat | null = null, fight: { by: Seat; mine: number; foe: number } | null = null;
  const fights: boolean[] = [], shares: number[] = [];
  let diff = scoreDiff(S);
  const clingers = (s: Seat) => S.units.filter((u) => u.owner !== s && E.canSteer(u) && E.unitLv(u) >= GROWN_LV && E.hd(u, E.baseOf(S, s)) === 1);
  const held: ({ clung: Clung; ids: number[]; off: boolean } | null)[] = [null, null];
  const boots: ({ t: SceneTurn; id: number } | null)[] = [null, null];
  const kept: (Set<number> | null)[] = [null, null];
  const bootEnd = (s: Seat, over: boolean) => { const b = boots[s], down = !!b && !S.units.some((u) => u.id === b.id); if (b) b.t.bootDown = down || (over ? null : false); boots[s] = null; };
  for (const [i, { seat, action, timeout }] of moves.entries()) {
    if (!t) {
      t = { turn: S.turn, seat, cards: 0, boots: 0, moves: 0, ended: false, far: false, miss: false, noHero: !E.ownsBot(S, seat), top: null, kills: 0, ups: 0, lost: [], core: [], stuck: startOf(E, S, seat, kept[seat]) };
      from = gap(); clash = false;
      bootEnd(seat, false);
      const on = clingers(seat), was = held[seat], base = E.baseOf(S, seat);
      if (was && !on.length) was.clung.out = was.off || !S.units.some((u) => was.ids.includes(u.id)) ? 'off' : 'left';
      t.clung = on.length ? { chased: [...S.units.filter((u) => u.auto), ...S.foes].some((x) => x.owner !== null && x.owner !== seat && E.hd(x, base) <= CHASE_REACH), out: null } : null;
      held[seat] = t.clung && { clung: t.clung, ids: on.map((u) => u.id), off: false };
      lvs = new Map();
      rivals = new Map(S.units.filter((u) => u.owner !== seat && E.canSteer(u)).map((u) => [u.id, { seat: u.owner, lv: E.unitLv(u), full: u.hp >= u.maxHp }]));
    }
    kept[seat] = countAction(E, S, seat, action, t.stuck!, t.cards) ?? kept[seat];
    if (action.type === 'play') t.cards++;
    if (action.type === 'summon') t.boots++;
    if (action.type === 'move') t.moves++;
    if (action.type === 'end') {
      const p = S.players[seat], cpu = p.energy >= 1 || E.energyRule(S).inf;
      t.ended = true;
      t.far = cpu && p.hand.length > 0 && !S.units.some((u) => u.owner === seat && E.canCast(S, u) && E.enemiesNear(S, seat, u, REACH).length);
      const shots = p.hand.filter((c) => E.CARDS[c.id].type === '攻撃' && E.cardCost(S, seat, c.id) <= p.energy);
      const aims = (uid: number, id: CardId, args: Pos[]): boolean => args.length === E.CARDS[id].steps.length || E.legalTargets(S, seat, uid, args).some((x) => aims(uid, id, [...args, x]));
      t.miss = shots.length > 0 && !shots.some((c) => aims(c.uid, c.id, []));
      t.poor = t.cards <= 1 && p.hand.length > 0 && p.hand.every((c) => E.cardCost(S, seat, c.id) > p.energy);
      if (S.units.some((u) => u.owner === seat && E.canSteer(u) && E.unitLv(u) >= E.GUARD_MAX_LV)) t.top = p.hand.some((c) => c.id === 'levelup');
    }
    for (const u of S.units) if (u.owner === seat && !lvs.has(u.id)) lvs.set(u.id, E.unitLv(u));
    const fxN = S.fxN, apart = (gap() ?? 1) > 1, foe = heroOf(1 - seat)?.id, uid = S.uid;
    const heroes = S.units.filter((u) => u.owner === seat && E.canSteer(u)).map((u) => ({ id: u.id, lv: E.unitLv(u), q: u.q, r: u.r }));
    if (action.type === 'summon' && S.units.some((u) => u.owner !== seat && E.canSteer(u) && E.hd(u, E.baseOf(S, seat)) <= BOOT_NEAR)) boots[seat] = { t, id: uid };
    const mate = action.type === 'move' ? E.pieceAt(S, action.to) : undefined, waits = action.type === 'end' ? watchWaits(E, S, seat) : null;
    if (!watch.around(() => rec.step(seat, action, timeout ? { timeout } : {})).ok) throw new Error(`${label}: ${i + 1}手目を打ち直せません`);
    const hits = rec.game().hits;
    if (waits) t.waits = waits();
    if (mate) (t.swaps ??= []).push({ kind: mate.kind, burst: S.fx.some((f) => f.n > fxN && f.card === 'boom' && f.by === seat) });
    if (action.type === 'end') t.raids = S.fx.filter((f) => f.n > fxN && f.card === 'intrude').map((f) => { const u = heroes.find((x) => E.same(x, f.from!))!; return { id: u.id, lv: u.lv, dmg: f.dmg }; });
    const byHero = (f: Fx) => !!f.hero || [0, 1].some((s) => { const u = heroOf(s); return !!u && !!f.from && E.same(u, f.from); });
    const duels = S.fx.filter((f) => f.n > fxN && f.kind === 'guard' && !f.auto && byHero(f));
    if (duels.length) clash = true;
    if (!fight && apart && duels.some((f) => f.id === foe && f.killed && f.from && E.hd(f.from, f.to) === 1)) fights.push(true);
    if (fight) {
      const has = (id: number, s: Seat) => S.units.some((u) => u.id === id && u.owner === s), mine = has(fight.mine, fight.by), left = has(fight.foe, 1 - fight.by);
      if (!mine || !left) { if (mine !== left) fights.push(mine); fight = null; }
    }
    if (!fight && action.type !== 'end' && gap() === 1) fight = { by: seat, mine: heroOf(seat)!.id, foe: heroOf(1 - seat)!.id };
    lead ??= S.units.find((u) => E.canSteer(u) && E.unitLv(u) >= E.HERO_LV)?.owner ?? null;
    t.kills += hits.slice(seen).filter((h) => h.killed && h.by === seat && h.owner !== seat).length;
    seen = hits.length;
    for (const u of S.units) if (u.owner === seat && E.canSteer(u) && lvs.has(u.id)) t.ups = Math.max(t.ups, E.unitLv(u) - lvs.get(u.id)!);
    for (const [id, r] of rivals) {
      const now = S.units.find((u) => u.id === id);
      if (now?.owner === r.seat) continue;
      t.lost.push({ ...r, how: now ? 'stolen' : 'killed' });
      rivals.delete(id);
    }
    if (action.type === 'end' || S.result) {
      const to = gap(), mid = (d: number) => d === 2 || d === 3;
      t.apart = from === null || to === null ? null : mid(from) && mid(to) && !clash;
      t.core = S.players.map((_, s) => E.baseOf(S, s).hp);
      const end = held[seat], n = t.turn;
      if (end) end.off = !clingers(seat).length;
      t.idle = watch.logs.filter((b) => b.endTurn === n && idleLoss(b)).map((b) => b.by);
      const d = scoreDiff(S);
      shares.push(shareOf((d + diff) / 2, E.coreHpOf(S)));
      diff = d;
      turns.push(t);
      t = null;
    }
  }
  for (const h of held) if (h?.off) h.clung.out = 'off';
  for (const s of [0, 1]) bootEnd(s, true);
  const wins = S.result ? E.winnersOf(S, S.result) : [];
  const score = (s: Seat) => (wins.length ? Number(wins.includes(s)) : 0.5);
  const early = earlyWin(shares, wins.length === 1 ? wins[0] : null);
  const [a, b] = (turns[EARLY_TURNS - 1] ?? turns[turns.length - 1]).core, back = a === b ? null : score(a < b ? 0 : 1);
  const cuts = burstOf(turns.map((x) => x.core), E.coreHpOf(S), score);
  return { label, seed, early, back, cuts, limit: S.result?.reason === 'turn_limit', first: score(S.first), lead3: lead === null ? null : score(lead), fights, done: doneLeft(shares), scores: [score(0), score(1)], builds: watch.logs, turns };
}

export interface Scene { name: string; feel: Feel; of: 'own' | 'foe'; hit: (t: SceneTurn, s: Seat) => boolean }
export type Feel = 'fun' | 'bad' | 'bore';
export const SCENES = {
  far: { name: '届く相手がいない', feel: 'bore', of: 'own', hit: (t) => t.far },
  miss: { name: '攻撃カードが届かない', feel: 'bore', of: 'own', hit: (t) => t.miss },
  walk: { name: '歩くだけ', feel: 'bore', of: 'own', hit: (t) => !t.cards && !t.boots && t.moves > 0 },
  stuck: { name: '何もできない', feel: 'bore', of: 'own', hit: (t) => t.noHero && !t.cards },
  lost: { name: '育てた1体を失う', feel: 'bad', of: 'foe', hit: (t, s) => t.lost.some((x) => x.seat === s && x.lv >= GROWN_LV) },
  idle: { name: '設備が1回も働かないうちに消えた', feel: 'bad', of: 'foe', hit: (t, s) => !!t.idle?.includes(s) },
  clung: { name: '張り付かれた', feel: 'bad', of: 'own', hit: (t) => !!t.clung },
  chased: { name: '張り付かれ、追い打ちもあった', feel: 'bad', of: 'own', hit: (t) => !!t.clung?.chased },
  poor: { name: 'CPU が足りず、カードを1枚以下しか使えない', feel: 'bore', of: 'own', hit: (t) => !!t.poor },
  chain: { name: '連鎖', feel: 'fun', of: 'own', hit: (t) => t.kills >= CHAIN || t.ups >= CHAIN },
} satisfies Record<string, Scene>;
export type SceneId = keyof typeof SCENES;
const SCENE_IDS = Object.keys(SCENES) as SceneId[];

const poolOf = (c: Scene, g: SceneGame, s: Seat) => g.turns.filter((t) => (c.of === 'own') === (t.seat === s));

export function leadChanges(g: SceneGame): number[] {
  let lead = 0;
  return g.turns.flatMap((t) => {
    const now = Math.sign(t.core[0] - t.core[1]), flip = now !== 0 && lead !== 0 && now !== lead;
    if (now) lead = now;
    return flip ? [t.turn] : [];
  });
}

const some = <T>(xs: (T | null | undefined)[]): T[] => xs.filter((x): x is T => x !== null && x !== undefined);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

function runs(g: SceneGame, hit: (t: SceneTurn) => boolean) {
  const long: number[] = [], gaps: number[] = [];
  for (const s of [0, 1]) {
    let run = 0, max = 0, last = -1;
    g.turns.filter((t) => t.seat === s).forEach((t, i) => {
      run = hit(t) ? run + 1 : 0;
      max = Math.max(max, run);
      if (hit(t)) { if (last >= 0) gaps.push(i - last); last = i; }
    });
    long.push(max);
  }
  return { long, gaps };
}

export const MARK_Z = 2.6;
export const MARK = '★';
export const MIN_SEEDS = 20;

export function clungTurns(g: SceneGame): { chased: boolean; score: number; off: boolean }[] {
  return [0, 1].flatMap((s) => {
    const own = g.turns.filter((t) => t.seat === s).map((t) => t.clung);
    return own.flatMap((c, i) => (c ? [{ chased: c.chased, score: g.scores?.[s] ?? 0.5, off: own.slice(i, i + OFF_TURNS).find((x) => !x || x.out)?.out === 'off' }] : []));
  });
}

export function raidRuns(g: SceneGame): number[] {
  return [0, 1].flatMap((s) => {
    const out: number[] = [], run = new Map<number, number>();
    for (const t of g.turns.filter((x) => x.seat === s)) {
      const ids = new Set(t.raids?.map((r) => r.id));
      for (const [id, n] of run) if (!ids.has(id)) { out.push(n); run.delete(id); }
      for (const id of ids) run.set(id, (run.get(id) ?? 0) + 1);
    }
    return [...out, ...run.values()];
  });
}

const ended = (g: SceneGame) => g.turns.filter((t) => t.ended);
const heroTurns = (g: SceneGame) => ended(g).filter((t) => !t.noHero);
const on = (ts: SceneTurn[], f: (t: SceneTurn) => boolean) => ts.map((t) => Number(f(t)));
const count = (ts: SceneTurn[], f: (t: SceneTurn) => boolean) => ts.filter(f).length;
const stucks = (ts: SceneTurn[]): Stuck[] => some(ts.map((t) => t.stuck));
const waited = (ts: SceneTurn[], n: 'worms' | 'autos', w: 'wormWaits' | 'autoWaits') => some(ts.map((t) => t.waits)).flatMap((x) => Array.from({ length: x[n] }, (_, i) => Number(i < x[w])));
const shut = (g: SceneGame) => stucks(g.turns.filter((t) => t.noHero)).map((k) => (k.way === 'cpu' ? null : k.way));
const sideTurns = (g: SceneGame) => (g.side === undefined ? [] : ended(g).filter((t) => t.seat === g.side));
const repeated = (g: SceneGame, of: (k: Stuck) => string | null) => sum([0, 1].map((s) => repeats(g.turns.filter((t) => t.seat === s).map((t) => (t.stuck ? of(t.stuck) : null)))));

export const ROWS: { key: string; name: string; unit: string; watch?: boolean; side?: boolean; of: (g: SceneGame) => number[] }[] = [
  { key: 'turns', name: '決着の手番', unit: '', watch: true, of: (g) => [g.turns.length] },
  { key: 'far', name: '退屈: 届く相手がいない（終えた手番のうち）', unit: '%', of: (g) => on(ended(g), SCENES.far.hit) },
  { key: 'miss', name: '退屈: 攻撃カードがどれも届かない（終えた手番のうち）', unit: '%', of: (g) => on(ended(g), SCENES.miss.hit) },
  { key: 'walk', name: `退屈: 歩くだけ（${OPENING_TURNS + 1}手番目から）`, unit: '%', of: (g) => on(g.turns.filter((t) => t.turn > OPENING_TURNS), SCENES.walk.hit) },
  { key: 'walkOpen', name: `退屈: 歩くだけ（始めの${OPENING_TURNS}手番）`, unit: '%', of: (g) => on(g.turns.filter((t) => t.turn <= OPENING_TURNS), SCENES.walk.hit) },
  { key: 'stuck', name: '退屈: 何もできない（全部の手番のうち）', unit: '%', of: (g) => on(g.turns, SCENES.stuck.hit) },
  { key: 'noAct', name: '何もできない: 手番の始めに、使えるカードも、動けるランナーも、起動できるマスも無い（全部の手番のうち）', unit: '%', of: (g) => stucks(g.turns).map((k) => Number(!!k.hand && !!k.way)) },
  { key: 'noActOwn', name: '何もできない: そのうち、手札のせい（相手の妨害ではない）で、行き場をふさいだのも自分のものか地形だけ', unit: '%', of: (g) => stucks(g.turns).map((k) => Number((k.hand === 'target' || k.hand === 'cpu') && k.way === 'own')) },
  { key: 'wayOwn', name: '行き場が無い: 手番の始めに動けも起動もできず、ふさいだのは自分のものか地形だけ（全部の手番のうち）', unit: '%', of: (g) => stucks(g.turns).map((k) => Number(k.way === 'own')) },
  { key: 'wayFoe', name: '行き場が無い: 同じく、相手のものもふさいでいる', unit: '%', of: (g) => stucks(g.turns).map((k) => Number(k.way === 'foe')) },
  { key: 'wayCpu', name: '行き場が無い: 起動の CPU が足りない', unit: '%', of: (g) => stucks(g.turns).map((k) => Number(k.way === 'cpu')) },
  { key: 'bootShut', name: '起動できるマスが無い: コアサーバーの隣が全部ふさがっている（ランナーがいない状態で始まった手番のうち）', unit: '%', of: (g) => shut(g).map((w) => Number(w !== null)) },
  { key: 'bootShutOwn', name: '起動できるマスが無い: そのうち、ふさいだのは自分のものか地形だけ', unit: '%', of: (g) => shut(g).map((w) => Number(w === 'own')) },
  { key: 'wormWait', name: '手番の終わりに、動きも攻撃もせずに待ったワーム（コアサーバーを狙うワームのうち）', unit: '%', of: (g) => waited(g.turns, 'worms', 'wormWaits') },
  { key: 'autoWait', name: '手番の終わりに、動きも攻撃もせずに待った自爆bot', unit: '%', of: (g) => waited(g.turns, 'autos', 'autoWaits') },
  { key: 'swaps', name: 'ランナーが動いて、自分の bot・ワームと場所が入れ替わった（1局）', unit: '回', of: (g) => [sum(g.turns.map((t) => t.swaps?.length ?? 0))] },
  { key: 'swapHeavy', name: 'そのうち、ファイアウォールbotと（1局）', unit: '回', of: (g) => [sum(g.turns.map((t) => t.swaps?.filter((x) => x.kind === 'heavy').length ?? 0))] },
  { key: 'swapBurst', name: 'そのうち、入れ替わった自爆botがその場で自爆した（1局）', unit: '回', of: (g) => [sum(g.turns.map((t) => t.swaps?.filter((x) => x.burst).length ?? 0))] },
  { key: 'handTarget', name: '手番の始めに使えるカードが1枚も無い: どれも選べる対象が無い（手札のせい。全部の手番のうち）', unit: '%', of: (g) => stucks(g.turns).map((k) => Number(k.hand === 'target')) },
  { key: 'handCpu', name: '手番の始めに使えるカードが1枚も無い: CPU が足りない', unit: '%', of: (g) => stucks(g.turns).map((k) => Number(k.hand === 'cpu')) },
  { key: 'handHero', name: '手番の始めに使えるカードが1枚も無い: ランナーがいない（相手に倒された）', unit: '%', of: (g) => stucks(g.turns).map((k) => Number(k.hand === 'hero')) },
  { key: 'dryTarget', name: '1枚も使えずに終えた: 動いた後も、どれも選べる対象が無い（手札のせい。終えた手番のうち）', unit: '%', of: (g) => stucks(ended(g)).map((k) => Number(k.dry === 'target')) },
  { key: 'dryCpu', name: '1枚も使えずに終えた: CPU が足りない', unit: '%', of: (g) => stucks(ended(g)).map((k) => Number(k.dry === 'cpu')) },
  { key: 'dryAgain', name: '1枚も使えずに終えた手番が、手札のせい（対象が無い）で2手番以上続いた（1局）', unit: '回', of: (g) => [repeated(g, (k) => (k.dry === 'target' ? k.dry : null))] },
  { key: 'dryCpuAgain', name: '同じく、CPU 不足で2手番以上続いた（1局）', unit: '回', of: (g) => [repeated(g, (k) => (k.dry === 'cpu' ? k.dry : null))] },
  { key: 'noNew', name: '新しい札が1枚も来なかった（2手番目からの自分の手番のうち）', unit: '%', of: (g) => some(stucks(g.turns).map((k) => k.fresh)).map((n) => Number(n === 0)) },
  { key: 'noNewAgain', name: '新しい札が1枚も来ない手番が、2手番以上続いた（1局）', unit: '回', of: (g) => [repeated(g, (k) => (k.fresh === 0 ? 'no' : null))] },
  { key: 'fresh', name: '1手番に新しく来た札', unit: '枚', of: (g) => some(stucks(g.turns).map((k) => k.fresh)) },
  { key: 'dead', name: '手番の終わり（捨てる前）に、選べる対象の無い手札', unit: '枚', of: (g) => stucks(ended(g)).map((k) => k.dead) },
  { key: 'left', name: '手番の終わりに残った CPU', unit: '', of: (g) => stucks(ended(g)).map((k) => k.left) },
  { key: 'drops', name: '1手番に捨てた札', unit: '枚', of: (g) => stucks(ended(g)).map((k) => k.drops) },
  { key: 'dropTurns', name: '捨てる札を選んだ手番（終えた手番のうち）', unit: '%', of: (g) => stucks(ended(g)).map((k) => Number(k.drops > 0)) },
  { key: 'ops', name: '1手番の操作（使う・動く・起動する・捨てる札を選ぶ・終える）', unit: '回', of: (g) => stucks(ended(g)).map((k) => k.ops) },
  { key: 'sideWin', name: '1つ目の山札の側: 勝率', unit: '%', watch: true, side: true, of: (g) => (g.side === undefined ? [] : [g.scores![g.side]]) },
  { key: 'sideCards', name: '1つ目の山札の側: 1手番に使ったカード', unit: '枚', side: true, of: (g) => sideTurns(g).map((t) => t.cards) },
  { key: 'sideDead', name: '1つ目の山札の側: 手番の終わり（捨てる前）に、選べる対象の無い手札', unit: '枚', side: true, of: (g) => stucks(sideTurns(g)).map((k) => k.dead) },
  { key: 'sideLeft', name: '1つ目の山札の側: 手番の終わりに残った CPU', unit: '', side: true, of: (g) => stucks(sideTurns(g)).map((k) => k.left) },
  { key: 'sideDry', name: '1つ目の山札の側: 1枚も使えずに終えた（どれも選べる対象が無い）', unit: '%', side: true, of: (g) => stucks(sideTurns(g)).map((k) => Number(k.dry === 'target')) },
  { key: 'sideNoNew', name: '1つ目の山札の側: 新しい札が1枚も来なかった', unit: '%', side: true, of: (g) => some(stucks(sideTurns(g)).map((k) => k.fresh)).map((n) => Number(n === 0)) },
  { key: 'top', name: `退屈: Lv${Main.GUARD_MAX_LV} なのにレベル上げが手札に残った（Lv${Main.GUARD_MAX_LV} のランナーがいて終えた手番のうち）`, unit: '%', of: (g) => some(g.turns.map((t) => t.top)).map(Number) },
  { key: 'killed', name: `嫌だった: Lv${GROWN_LV}以上を倒された（1局）`, unit: '回', of: (g) => [sum(g.turns.map((t) => t.lost.filter((x) => x.how === 'killed' && x.lv >= GROWN_LV).length))] },
  { key: 'idle', name: '嫌だった: 設備が1回も働かないうちに消えた（置いた・奪った設備のうち）', unit: '%', of: (g) => (g.builds ?? []).map((b) => Number(idleLoss(b))) },
  { key: 'clung', name: `嫌だった: 張り付かれた手番（Lv${GROWN_LV}以上の敵のランナーが、自分のコアサーバーの隣にいて始まった。1局）`, unit: '回', of: (g) => [clungTurns(g).length] },
  { key: 'clungRun', name: '嫌だった: 張り付かれた手番が続いた一番長い回数（張り付かれた側の平均。自分の手番で）', unit: '回', of: (g) => runs(g, SCENES.clung.hit).long.filter((n) => n > 0) },
  { key: 'chased', name: `嫌だった: 張り付かれ、追い打ちもあった手番（敵のワームか自爆botも、コアサーバーから${CHASE_REACH}マス以内にいた。1局）`, unit: '回', of: (g) => [clungTurns(g).filter((c) => c.chased).length] },
  { key: 'clungOff', name: `張り付かれた手番から、自分の${OFF_TURNS}手番以内に、敵のランナーを倒すか、どかせた`, unit: '%', of: (g) => clungTurns(g).map((c) => Number(c.off)) },
  { key: 'clungWin', name: '張り付かれた手番の側が、最後に勝った', unit: '%', of: (g) => clungTurns(g).map((c) => c.score) },
  { key: 'aloneWin', name: '張り付かれた手番の側が、最後に勝った: 追い打ちが無いとき', unit: '%', of: (g) => clungTurns(g).filter((c) => !c.chased).map((c) => c.score) },
  { key: 'chasedWin', name: '張り付かれた手番の側が、最後に勝った: 追い打ちがあるとき', unit: '%', of: (g) => clungTurns(g).filter((c) => c.chased).map((c) => c.score) },
  { key: 'raid', name: `嫌だった: Lv${GROWN_LV}以上のランナーに侵入された手番（1局）`, unit: '回', of: (g) => [count(g.turns, (t) => !!t.raids?.some((r) => r.lv >= GROWN_LV))] },
  { key: 'raidRun', name: 'ランナーが、続けて侵入した手番の数（取り付いた1回ごと。離れるか倒れるまで）', unit: '回', of: raidRuns },
  { key: 'raidLong', name: `取り付いた1回のうち、${LONG_RAID}手番以上続いた`, unit: '%', of: (g) => raidRuns(g).map((n) => Number(n >= LONG_RAID)) },
  { key: 'raidBig', name: `Lv${BIG_LV}以上のランナーから受けた侵入のダメージ（1局）`, unit: '', of: (g) => [sum(g.turns.flatMap((t) => (t.raids ?? []).filter((r) => r.lv >= BIG_LV).map((r) => r.dmg)))] },
  { key: 'bootDown', name: `嫌だった: 起動したランナーが、次の自分の手番までに倒された（敵のランナーが、自分のコアサーバーから${BOOT_NEAR}マス以内にいるときに起動したうち）`, unit: '%', of: (g) => some(g.turns.map((t) => t.bootDown)).map(Number) },
  { key: 'raidFirst', name: '先に侵入した側が、最後に勝った', unit: '%', of: (g) => { const t = g.turns.find((x) => x.raids?.length); return some([t && g.scores?.[t.seat]]); } },
  { key: 'poor', name: '退屈: CPU が足りず、カードを1枚以下しか使えなかった（終えた手番のうち）', unit: '%', of: (g) => on(ended(g), SCENES.poor.hit) },
  { key: 'done', name: `退屈: 片方の形勢が ${100 * DONE_SHARE}% 以下になってから、決着まで（ならなければ 0）`, unit: '手番', of: (g) => some([g.done]) },
  { key: 'chain', name: '楽しかった: 連鎖（全部の手番のうち）', unit: '%', of: (g) => on(g.turns, SCENES.chain.hit) },
  { key: 'chain4', name: '1手番に4体以上倒した（全部の手番のうち）', unit: '%', of: (g) => on(g.turns, (t) => t.kills >= 4) },
  { key: 'cards', name: '1手番に使ったカード（ランナーがいて終えた手番の平均）', unit: '枚', of: (g) => heroTurns(g).map((t) => t.cards) },
  { key: 'moves', name: '1手番に動いた回数（ランナーがいて終えた手番の平均。カードで動いた分は入れない）', unit: '回', of: (g) => heroTurns(g).map((t) => t.moves) },
  { key: 'ups2', name: '1手番に2レベル以上上がった（1局）', unit: '回', of: (g) => [count(g.turns, (t) => t.ups >= 2)] },
  { key: 'full', name: '満タンのランナーが1手番で倒された（1局）', unit: '回', of: (g) => [sum(g.turns.map((t) => t.lost.filter((x) => x.how === 'killed' && x.full).length))] },
  { key: 'first', name: '先手の勝率', unit: '%', watch: true, of: (g) => some([g.first]) },
  { key: 'lead3', name: `先に Lv${GROWN_LV} になった側の勝率（勝っていることの印。勝ちの原因としては使わない）`, unit: '%', of: (g) => some([g.lead3]) },
  { key: 'early', name: `${EARLY_TURNS}手番目までに差が付き（点数の差 ${EARLY_LEAD} 以上。形勢 ${Math.round(100 * EARLY_SHARE)}% 以上）、そのまま終わった`, unit: '%', watch: true, of: (g) => some([g.early]).map(Number) },
  { key: 'back', name: `${EARLY_TURNS}手番目の終わりにコアサーバーの耐久が低かった側が、最後に勝った`, unit: '%', watch: true, of: (g) => some([g.back]) },
  { key: 'cutFirst', name: '先に相手のコアサーバーを削った側が、最後に勝った', unit: '%', of: (g) => some([g.cuts?.first]) },
  { key: 'burst', name: `先に1手番で相手のコアサーバーを ${BURST_DMG} 以上削った側が、最後に勝った`, unit: '%', of: (g) => some([g.cuts?.burst?.score]) },
  { key: 'burstLeft', name: `コアサーバーが初めて1手番で ${BURST_DMG} 以上減ってから、決着まで`, unit: '手番', of: (g) => some([g.cuts?.burst?.left]) },
  { key: 'clean', name: '勝った側のコアサーバーが、始めの耐久のまま終わった', unit: '%', of: (g) => some([g.cuts?.clean]).map(Number) },
  { key: 'apart', name: 'ランナーどうしが2〜3マスのまま、どちらも相手のランナーを攻撃せずに終わった（両方にランナーがいた手番のうち）', unit: '%', of: (g) => some(g.turns.map((t) => t.apart)).map(Number) },
  { key: 'enter', name: '先に隣へ入った側が、相手のランナーを先に倒した（ランナーどうしが隣り合い、どちらかが倒れたうち）', unit: '%', of: (g) => (g.fights ?? []).map(Number) },
  { key: 'chainGap', name: '楽しかった: 連鎖から次の連鎖まで（自分の手番で）', unit: '手番', of: (g) => runs(g, SCENES.chain.hit).gaps },
  { key: 'lead', name: '白熱: 優勢な側が入れ替わった回数（1局）', unit: '回', of: (g) => [leadChanges(g).length] },
  { key: 'limit', name: '終わらない: 手番の上限まで行った割合', unit: '%', of: (g) => [Number(g.limit)] },
];

export interface Column { name: string; games: number; seeds: number; values: Record<string, number | null>; sd: Record<string, number | null> }

export function meanSd(lists: number[][]): { mean: number | null; sd: number | null } {
  const n = lists.length, all = sum(lists.map((x) => x.length));
  if (!all) return { mean: null, sd: null };
  const m = sum(lists.map(sum)) / all, off = sum(lists.map((x) => (sum(x) - m * x.length) ** 2));
  return { mean: m, sd: n > 1 ? Math.sqrt((n / (n - 1)) * off) / all : null };
}

export function sceneColumn(name: string, games: SceneGame[]): Column {
  const bySeed = new Map<number | SceneGame, SceneGame[]>();
  for (const g of games) bySeed.set(g.seed ?? g, [...(bySeed.get(g.seed ?? g) ?? []), g]);
  const seeds = [...bySeed.values()], col: Column = { name, games: games.length, seeds: seeds.length, values: {}, sd: {} };
  for (const r of ROWS) {
    const { mean, sd } = meanSd(seeds.map((gs) => gs.flatMap(r.of))), k = r.unit === '%' ? 100 : 1;
    col.values[r.key] = mean === null ? null : k * mean;
    col.sd[r.key] = sd === null ? null : k * sd;
  }
  return col;
}

export interface ColumnGroup { from: Column; to: Column[] }

export function diffOf(a: Column, b: Column, key: string): { diff: number; sd: number | null; marked: boolean } | null {
  const [x, y, p, q] = [a.values[key], b.values[key], a.sd[key], b.sd[key]];
  if (x == null || y == null) return null;
  const sd = p == null || q == null ? null : Math.hypot(p, q);
  return { diff: y - x, sd, marked: sd !== null && Math.min(a.seeds, b.seeds) >= MIN_SEEDS && Math.abs(y - x) > MARK_Z * sd };
}

export const digits = (unit: string) => (unit === '%' ? 1 : unit === '回' ? 3 : 2);

export const MARKED_ROWS = 6;

export function sceneTable(groups: ColumnGroup[], brief = false): string {
  const num = (x: number | null | undefined, unit: string, suffix = unit) => (x == null ? '－' : `${x.toFixed(digits(unit))}${suffix}`);
  const heads = groups.flatMap((g) => [g.from.name, ...g.to.flatMap((c) => [c.name, '差'])]);
  const width = (sd: number | null, unit: string) => (sd === null ? '' : ` ± ${sd.toFixed(digits(unit))}`);
  const z = (key: string) => Math.max(0, ...groups.flatMap((g) => g.to.map((c) => { const d = diffOf(g.from, c, key); return d?.marked ? Math.abs(d.diff) / (d.sd || 1e-9) : 0; })));
  const marked = ROWS.filter((r) => !r.watch && z(r.key) > 0).sort((a, b) => z(b.key) - z(a.key)), top = new Set(marked.slice(0, MARKED_ROWS));
  return [
    `| 場面 | ${heads.join(' | ')} |`, `|---|${heads.map(() => '---:').join('|')}|`,
    ...(brief ? [] : [`| 局数 | ${groups.flatMap((g) => [`${g.from.games}局`, ...g.to.flatMap((c) => [`${c.games}局`, '－'])]).join(' | ')} |`]),
    ...ROWS.filter((r) => (!brief || r.watch || top.has(r)) && !(r.side && groups.every((g) => [g.from, ...g.to].every((c) => c.values[r.key] == null)))).map((r) => `| ${r.name} | ${groups.flatMap((g) => {
      const from = g.from.values[r.key];
      return [num(from, r.unit) + (g.to.length || from == null ? '' : width(g.from.sd[r.key], r.unit)), ...g.to.flatMap((c) => {
        const d = diffOf(g.from, c, r.key);
        return [num(c.values[r.key], r.unit), d ? `${d.diff >= 0 ? '+' : ''}${num(d.diff, r.unit, r.unit === '%' ? 'pt' : r.unit)}${width(d.sd, r.unit)}${d.marked ? ` ${MARK}` : ''}` : '－'];
      })];
    }).join(' | ')} |`),
    ...(brief && marked.length > top.size ? ['', `ほかに ${MARK} が ${marked.length - top.size} 行`] : []),
  ].join('\n');
}

export function groupNotes(groups: ColumnGroup[]): string[] {
  const pairs = groups.flatMap((g) => g.to.map((c) => [g.from, c] as const));
  if (!pairs.length) return ['± は偶然の幅（種を変えて打ち直したときの動きの大きさ。標準偏差）'];
  return [
    `± は差の偶然の幅（標準偏差）。${MARK} は、差が幅の ${MARK_Z} 倍を超えた行。何も変えていなくても、${ROWS.length} 行のうち平均 ${(ROWS.length * 0.01).toFixed(1)} 行ほどに付く`,
    ...(pairs.some(([a, b]) => Math.min(a.seeds, b.seeds) < MIN_SEEDS) ? [`ステージごとの局数が ${MIN_SEEDS} より少ない列には、${MARK} を付けない`] : []),
    ...pairs.filter(([a, b]) => a.games === b.games && ROWS.every((r) => a.values[r.key] === b.values[r.key]))
      .map(([a, b]) => `⚠ 「${b.name}」は「${a.name}」と、どの値もまったく同じ。変更が効いていないか、この対戦に関わらない変更`),
  ];
}

export function sceneExamples(games: SceneGame[]): string[] {
  const line = (name: string, xs: (string | undefined)[]) => `- ${name}: ${xs.filter(Boolean).slice(0, EXAMPLES).join('、') || 'なし'}`;
  return [
    ...SCENE_IDS.map((id) => line(SCENES[id].name, games.map((g) => {
      const c: Scene = SCENES[id], t = [0, 1].flatMap((s) => poolOf(c, g, s).filter((x) => c.hit(x, s)))[0];
      return t && `${g.label} の${t.turn}手番目`;
    }))),
    line('優勢な側が入れ替わった', games.map((g) => leadChanges(g).map((t) => `${g.label} の${t}手番目`)[0])),
    line('手番の上限まで行った', games.map((g) => (g.limit ? g.label : undefined))),
  ];
}

export type Marks = Record<string, Record<string, Partial<Record<Feel, number[]>>>>;
export interface MarkRow { name: string; marked: number; hits: number; expected: number; p: number; outside: number }

const choose = (n: number, k: number) => { let x = 1; for (let i = 0; i < k; i++) x = (x * (n - i)) / (i + 1); return k > n ? 0 : x; };

export function matchMarks(c: Scene, games: Map<string, SceneGame>, marks: Marks): MarkRow {
  const r: MarkRow = { name: c.name, marked: 0, hits: 0, expected: 0, p: 0, outside: 0 };
  let odds = [1];
  for (const [id, seats] of Object.entries(marks)) for (const [seat, feels] of Object.entries(seats)) {
    const g = games.get(id);
    if (!g) throw new Error(`レビューの手番にある対戦 ${id} が、棋譜にありません`);
    const pool = poolOf(c, g, Number(seat)), hit = pool.filter((t) => c.hit(t, Number(seat))), list = [...new Set(feels[c.feel] ?? [])];
    const m = list.filter((x) => pool.some((t) => t.turn === x)).length;
    r.outside += list.length - m;
    if (!m) continue;
    r.marked += m;
    r.hits += hit.filter((t) => list.includes(t.turn)).length;
    r.expected += (m * hit.length) / pool.length;
    const next = Array.from({ length: odds.length + m }, () => 0);
    odds.forEach((p, i) => { for (let k = 0; k <= m; k++) next[i + k] += (p * choose(hit.length, k) * choose(pool.length - hit.length, m - k)) / choose(pool.length, m); });
    odds = next;
  }
  r.p = sum(odds.slice(r.hits));
  return r;
}

const FEEL: Record<Feel, string> = { fun: '楽しかった', bad: '嫌だった', bore: '退屈だった' };

export function marksTable(games: Map<string, SceneGame>, marks: Marks): string {
  return [
    '| 数え方 | レビューの問い | 挙がった手番 | 数え方でも選ばれた | 偶然なら | 偶然でこれ以上当たる確率 | 数える対象に無い手番 |', '|---|---|---:|---:|---:|---:|---:|',
    ...SCENE_IDS.map((id) => {
      const r = matchMarks(SCENES[id], games, marks), pct = (x: number) => (r.marked ? `${((100 * x) / r.marked).toFixed(0)}%` : '－');
      return `| ${r.name} | ${FEEL[SCENES[id].feel]} | ${r.marked} | ${pct(r.hits)}（${r.hits}） | ${pct(r.expected)}（${r.expected.toFixed(1)}） | ${r.p.toFixed(3)} | ${r.outside} |`;
    }),
  ].join('\n');
}

export function watchRows(rows: GameRow[]) {
  const games = new Map<string, SceneGame>(), skipped: string[] = [];
  for (const row of rows) {
    const r = row.game_mode ? { error: '4人の対戦' } : replayRow(row);
    if ('error' in r) skipped.push(`id ${row.id}: ${r.error}`);
    else games.set(String(row.id), watchGame(Main, row.seed, gameOptsOf(row), typeof row.moves === 'string' ? JSON.parse(row.moves) : row.moves, `id ${row.id}`));
  }
  return { games, skipped };
}

interface SimTask { row: number; stage: StageId; energy: EnergyMode; seed: number; decks?: (CardId[] | null)[]; side?: Seat }
export const decksWith = (card: CardId, i: number): CardId[][] => { const d = swapCard(Main.DECK, i % Main.DECK.length, card); return [d, [...d]]; };
const decksOf = ([a, b]: [string, string], seed: number): Pick<SimTask, 'decks' | 'side'> => { const side = a === b ? undefined : seed % 2 ? 0 : 1; return { decks: (side === 1 ? [b, a] : [a, b]).map((x) => SAMPLE_DECKS[x].deck), side }; };
export const BLANK = { card: 'throttle', rule: 'blankcard', name: '空のカード' } as const;

if (!isMainThread && workerData?.sceneJobs) {
  const { dirs, sceneJobs } = workerData as { dirs: (string | null)[]; sceneJobs: { i: number; dir: number; t: SimTask }[] };
  const mods = await Promise.all(dirs.map(importFrom));
  for (const { i, dir, t } of sceneJobs) {
    const { E, cpu } = mods[dir], lv = cpu.DEFAULT_CPU_LEVEL;
    const g = simGame(E, cpu, t.seed, { stage: t.stage, energyMode: t.energy, ...(t.decks ? { decks: t.decks } : {}) }, [lv, lv]);
    parentPort!.postMessage({ i, g: { ...watchGame(E, t.seed, g.opts, g.moves, `${E.STAGES[t.stage].name} 種${t.seed}`), side: t.side } });
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      input: { type: 'string', multiple: true, default: [] },
      marks: { type: 'string', multiple: true, default: [] },
      case: { type: 'string', multiple: true, default: [] },
      with: { type: 'string' },
      decks: { type: 'string' },
      energy: { type: 'string', default: 'std' },
      stage: { type: 'string', default: 'all' },
      games: { type: 'string', short: 'g', default: '300' },
      seed: { type: 'string', short: 's', default: '1' },
      jobs: { type: 'string', short: 'j', default: String(Math.max(1, availableParallelism() - 1)) },
      json: { type: 'string' },
      before: { type: 'string' },
      out: { type: 'string', default: reportPath('scenes') },
      ...SHARD_OPTIONS,
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(`使い方: npm run balance:scenes -- [--energy std,more,inf] [--stage all|standard,wide,...] [--games 300] [--case "名前:KEY=数,rule:名前" ...] [--with escalate | --decks A,B] [--json 値.json] [--before 値.json] [--seed 1] [--jobs N] [--out 表.md] [--shard 3/20 | --merge]
        npm run balance:scenes -- --input 行.json [--input ...] [--marks 手番.json ...]
  退屈・嫌だった・楽しかった場面（issue #452）を、ふつうのコンピュータどうしの対戦か、渡した棋譜から数える。合格・不合格は付けない
  --energy CPU の形（カンマ区切り。既定は std だけ。more・inf は選べなくした形で、頼んだときだけ測る。issue #499）
  --games  CPU の形・案ごとの、ステージごとの局数（6ステージなので、既定は 1800局）
  --case   ルールや数字の変更を当てて測る（書き方は balance:try と同じ）。無ければ今のまま。2つ以上なら、最初の案との差を並べる
  --with   両方の山札の1枚をこのカードに替える（標準の山札に無いカードを変えたとき。1つ前の版のルールは --case "前:RULE_VERSION=数" で並べられる。issue #625）。同じ1枚を、最初の案のルールで何も起きない空のカードに替えた対戦もいつも打ち、それとの差を並べる
  --decks  山札の見本 A,B（scripts/balance/decks.ts の名前）を戦わせ、席は種ごとに入れ替える。A の側だけを数えた行も出す。A と B が同じなら、両方がその山札
  --json   値を書き出す。変更の前のコードで書き出し、変更の後のコードで --before に渡すと、前・後・差を並べる
  --before 前に --json で書き出した値
  --input  コンピュータに打たせず、棋譜（npm run balance:d1 -- --save の行）を数える。ファイルごとに1列
  --marks  レビューに書かれた手番（{ 行の id: { 席: { fun: [手番], bad: [...], bore: [...] } } }）と照らし合わせる。--input と同じ順に渡す
${SHARD_HELP}
${outHelp('scenes')}
  差には偶然の幅（±）を付け、幅の ${MARK_Z} 倍を超えた行に ${MARK} を付ける。標準出力には、いつも見る行（${ROWS.filter((r) => r.watch).length}行）と、${MARK} の行を大きい順に ${MARKED_ROWS} 行までだけを出す
${SET_HELP}`);
    return;
  }
  const part = partOf(values);
  if (part && values.input.length) throw new Error('--shard と --merge は、--input（対戦を打たない）とは一緒に使えません');
  if (values.marks.length && values.marks.length !== values.input.length) throw new Error('--marks は --input と同じ数だけ渡してください');
  const columns: { name: string; games: SceneGame[]; blank?: boolean }[] = [], notes: string[] = [], extra: string[] = [];
  let cases = 1;
  const before: Column[] | null = values.before ? JSON.parse(readFileSync(values.before, 'utf8')) : null;
  if (before?.some((c) => !c.sd)) throw new Error(`--before の ${values.before} に、偶然の幅がありません（issue #637 より前の形）。今の npm run balance:scenes の --json で打ち直してください`);
  const checkBefore = () => { if (before && !columns.some((c) => !c.blank && before.some((b) => b.name === c.name))) throw new Error(`--before に、同じ名前の列（${columns.map((c) => c.name).join('・')}）がありません`); };
  if (values.input.length) {
    const all = new Map<string, SceneGame>(), allMarks: Marks = {};
    values.input.forEach((path, i) => {
      const { games, skipped } = watchRows(rowsOf(JSON.parse(readFileSync(path, 'utf8'))));
      const name = `棋譜${i + 1}`;
      columns.push({ name, games: [...games.values()] });
      notes.push(`${name}: ${path}（${games.size} 局${skipped.length ? `。数えなかった ${skipped.length} 局: ${skipped.slice(0, 5).join('、')}` : ''}）`);
      if (!values.marks.length) return;
      const marks: Marks = JSON.parse(readFileSync(values.marks[i], 'utf8'));
      for (const [id, g] of games) all.set(`${i}-${id}`, g);
      for (const [id, m] of Object.entries(marks)) allMarks[`${i}-${id}`] = m;
      extra.push('', `## レビューとの照らし合わせ: ${name}`, '', marksTable(games, marks));
    });
    checkBefore();
    if (values.marks.length > 1) extra.push('', '## レビューとの照らし合わせ: 全部', '', marksTable(all, allMarks));
  } else {
    const list = (values.case.length ? values.case : ['今:']).map(parseCase);
    cases = list.length;
    const energies = values.energy.split(',').map((x) => Main.parseEnergyMode(x)), stages = values.stage === 'all' ? Main.balanceStageIdsFor('duel') : values.stage.split(',').map((x) => Main.parseStage(x));
    if (energies.some((x) => !x)) throw new Error(`--energy は ${Main.ENERGY_MODES.join('・')} のどれかです`);
    if (stages.some((x) => !x || !Main.stageIdsFor('duel').includes(x))) throw new Error(`--stage は ${Main.stageIdsFor('duel').join('・')}・all のどれかです`);
    const games = Number(values.games), seed0 = Number(values.seed), card = values.with as CardId | undefined;
    if (card && !Main.DECK_CHOICES.includes(card)) throw new Error(`--with は ${Main.DECK_CHOICES.join('・')} のどれかです`);
    const pair = values.decks ? parseDeckPair(values.decks) : null;
    if (pair && card) throw new Error('--with と --decks は、一緒には使えません');
    if (!Number.isInteger(games) || games < 1 || !Number.isInteger(seed0)) throw new Error('--games と --seed は整数で指定してください');
    const dirs: (string | null)[] = [];
    try {
      if (card) list.push({ name: BLANK.name, sets: list[0].sets, rules: [...list[0].rules, BLANK.rule] });
      for (const c of list) dirs.push(c.sets.length || c.rules.length ? prepareDir(c.sets, c.rules) : null);
      const jobs = list.flatMap((c, dir) => energies.flatMap((energy) => {
        const blank = dir >= cases, row = columns.push({ name: `${blank || values.case.length ? `${c.name} ` : ''}⚡${Main.ENERGY_RULES[energy!].label}`, games: [], blank }) - 1;
        return stages.flatMap((stage) => Array.from({ length: games }, (_, k) => ({ dir, t: { row, stage: stage!, energy: energy!, seed: seed0 + k, ...(pair ? decksOf(pair, seed0 + k) : {}), ...(card ? { decks: decksWith(blank ? BLANK.card : card, k) } : {}) } })));
      })).map((x, i) => ({ i, ...x }));
      checkBefore();
      const split = await playSplit<SceneGame>(part, [CPU_VERSION, Main.RULE_VERSION, list], jobs, (ids, done) => {
        const n = Math.min(Math.max(1, Number(values.jobs)), ids.length);
        return Promise.all(Array.from({ length: n }, (_, k) => new Promise<void>((resolve, reject) => {
          const w = new Worker(new URL(import.meta.url), { workerData: { dirs, sceneJobs: ids.filter((_, j) => j % n === k).map((i) => jobs[i]) } });
          w.on('message', ({ i, g }: { i: number; g: SceneGame }) => done(i, g));
          w.on('error', reject);
          w.on('exit', (code) => (code ? reject(new Error(`子スレッドが ${code} で終わりました`)) : resolve()));
        })));
      });
      if (!split) return;
      split.results.forEach((g, i) => columns[jobs[i].t.row].games.push(g));
      notes.push(`コンピュータ ${CPU_VERSION}（両方ふつう、${pair ? `山札は ${pair.map((x) => SAMPLE_DECKS[x].name).join(' 対 ')}` : '標準の山札'}${card ? `の1枚を「${Main.CARDS[card].name}」に替えたもの` : ''}）、ルールの版 ${Main.RULE_VERSION}、コアサーバーの耐久 ${Main.BASE_HP}（案で変えたものは除く）、ステージごとに ${games} 局（種 ${seed0} から）`);
    } finally {
      for (const d of dirs) removeDir(d);
    }
  }
  const table = columns.map((c) => sceneColumn(c.name, c.games)), main = table.filter((_c, i) => !columns[i].blank), per = main.length / cases;
  if (values.json) writeFileSync(values.json, JSON.stringify(table, null, 1));
  const groups: ColumnGroup[] = before ? main.map((c) => {
    const old = before.find((b) => b.name === c.name);
    return old ? { from: { ...old, name: `${c.name} 前` }, to: [{ ...c, name: `${c.name} 後` }] } : { from: c, to: [] };
  }) : main.slice(0, per).map((from, e) => ({ from, to: main.filter((_c, i) => i >= per && i % per === e) }));
  const blanks: ColumnGroup[] = table.filter((_c, i) => columns[i].blank).map((from, e) => ({ from, to: main.filter((_c, i) => i % per === e) }));
  const tables = (brief: boolean) => [sceneTable(groups, brief), ...(blanks.length ? ['', '## 空のカードとの差', '', ...groupNotes(blanks).map((x) => `- ${x}`), '', sceneTable(blanks, brief)] : [])];
  const head = ['# 退屈・嫌だった・楽しかった場面（npm run balance:scenes）', '', ...[...notes, ...groupNotes(groups)].map((x) => `- ${x}`), ''];
  writeReport(values.out, [...head, ...tables(false), ...extra, ...columns.flatMap((c) => ['', `## 例: ${c.name}`, '', ...sceneExamples(c.games)])].join('\n'));
  console.log([...head, ...tables(true), ...extra, '', `全部の行と、場面ごとの例: ${values.out}`].join('\n'));
}

if (isMainThread && process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e: Error) => { console.error(e.message); process.exit(1); });
}
