import type { Action, Build, Fx, Game, Pos, Seat, Unit } from '../../src/engine.ts';
import * as Main from '../../src/engine.ts';
import type { CpuModule } from './patch.ts';
import type { EngineModule } from './stats.ts';
import { finishTurn, heroCount, heroOf, mean, num, pct } from './turn.ts';
import type { HeroTurn } from './turn.ts';

export interface Counter { turn: (seat: Seat) => void; act: (seat: Seat, action: Action) => (before: Unit | undefined, after: Unit | undefined) => void; end?: (seat: Seat) => void }
interface Watched { E: EngineModule; cpu: CpuModule; S: Game; mark: Seat }


export interface ThrottleLog extends HeroTurn { hit: boolean; again: boolean; free?: HeroTurn }
export function countThrottle({ E, cpu, S }: Watched, out: ThrottleLog[]): Counter {
  const last = [0, 0];
  let now = heroCount(undefined);
  const freeTurn = (s: Seat): HeroTurn => {
    const T = E.copyGame(S), u = heroOf(E, T, s)!;
    delete u.throttled;
    const c = heroCount(u);
    finishTurn(E, cpu, T, s, c.step);
    return c.t;
  };
  return {
    turn: (seat) => {
      const hero = heroOf(E, S, seat), hit = !!hero?.throttled;
      now = heroCount(hero);
      out.push(Object.assign(now.t, { hit, again: hit && last[seat] === hero!.id, ...(hit ? { free: freeTurn(seat) } : {}) }));
      last[seat] = hit ? hero!.id : 0;
    },
    act: () => now.step,
  };
}

const turnRow = (name: string, ts: HeroTurn[]) => `| ${name} | ${ts.length} | ${num(mean(ts.map((t) => t.kills)))} | ${num(mean(ts.map((t) => t.steps)))} | ${pct(mean(ts.map((t) => Number(t.kills >= 2))))} | ${pct(mean(ts.map((t) => Number(t.kills >= 3))))} |`;
const TURN_HEAD = '| 手番 | 数 | 倒した数 | 進んだマス | 2体以上倒した | 3体以上倒した |', TURN_LINE = '|---|---:|---:|---:|---:|---:|';
const old = (t: HeroTurn) => t.lv >= Main.HERO_LV;
const changed = <T extends HeroTurn>(ts: T[], free: (t: T) => HeroTurn) => `倒す数が減った: ${pct(mean(ts.map((t) => Number(t.kills < free(t).kills))))}、倒す数も進むマスも変わらなかった: ${pct(mean(ts.map((t) => Number(t.kills === free(t).kills && t.steps === free(t).steps))))}`;
export function throttleTable(name: string, ts: ThrottleLog[], games: number): string[] {
  if (!ts.length) return [];
  const hits = ts.filter((t) => t.hit), frees = (xs: ThrottleLog[]) => xs.map((t) => t.free!);
  return ['', `## ランナーの1手番（アカウントロック）: ${name}`, '', TURN_HEAD, TURN_LINE,
    ...([['Lv1 から（全部）', () => true], [`Lv${Main.HERO_LV} 以上`, old]] as const).flatMap(([who, f]) => [
      turnRow(`${who}: かかっていない`, ts.filter((t) => t.lv && !t.hit && f(t))),
      ...(hits.length ? [turnRow(`${who}: かかった`, hits.filter(f)), turnRow(`${who}: かかった手番で、もしかかっていなければ`, frees(hits.filter(f)))] : [])]),
    ...(hits.length ? ['', `- かかった手番 ${hits.length}（1局に ${num(hits.length / games)}）のうち、同じランナーに2手番続けてかかった: ${pct(mean(hits.map((t) => Number(t.again))))}`,
      `- かかった手番のうち、Lv${Main.HERO_LV} 以上: ${pct(mean(hits.map((t) => Number(old(t)))))}、${changed(hits, (t) => t.free!)}`] : [])];
}


interface PitTurn extends HeroTurn { enter: boolean }
export interface PitLog extends PitTurn { stuck: boolean; again: boolean; free: PitTurn }
const pitsOf = (E: EngineModule, S: Game, s: Seat): Build[] => S.builds.filter((b) => b.kind === 'tarpit' && b.hp > 0 && !E.allied(S, b.owner, s));
export function harmless<T>(E: EngineModule, f: () => T): T {
  const was = E.BUILD.tarpit.stops;
  E.BUILD.tarpit.stops = false;
  try { return f(); } finally { E.BUILD.tarpit.stops = was; }
}
function pitCount(E: EngineModule, S: Game, s: Seat) {
  const c = heroCount(heroOf(E, S, s)), t: PitTurn = Object.assign(c.t, { enter: false });
  let pits = pitsOf(E, S, s);
  return { t, step: (a: Unit | undefined, b: Unit | undefined) => {
    c.step(a, b);
    if (a && b && !E.same(a, b) && pits.some((p) => E.hd(p, b) === 1)) t.enter = true;
    pits = pitsOf(E, S, s);
  } };
}
export function countPits({ E, cpu, S }: Watched, out: PitLog[]): Counter {
  const last = [0, 0];
  let now = pitCount(E, S, 0), free: PitTurn | null = null, stuck = 0;
  const freeTurn = (s: Seat): PitTurn => {
    const T = E.copyGame(S), c = pitCount(E, T, s);
    harmless(E, () => finishTurn(E, cpu, T, s, c.step));
    return c.t;
  };
  return {
    turn: (seat) => { free = heroOf(E, S, seat) && pitsOf(E, S, seat).length ? freeTurn(seat) : null; now = pitCount(E, S, seat); stuck = 0; },
    act: () => (before, after) => { now.step(before, after); if (after?.stuck) stuck = after.id; },
    end: (seat) => {
      if (free) out.push({ ...now.t, stuck: !!stuck, again: !!stuck && last[seat] === stuck, free });
      last[seat] = stuck;
    },
  };
}
export function pitTable(name: string, ts: PitLog[], games: number): string[] {
  if (!ts.length) return [];
  const row = (who: string, xs: PitTurn[]) => `${turnRow(who, xs)} ${pct(mean(xs.map((t) => Number(t.enter))))} |`, stuck = ts.filter((t) => t.stuck), would = ts.filter((t) => t.free.enter);
  return ['', `## 敵のターピットが盤にある、ランナーの1手番: ${name}`, '', `${TURN_HEAD} 隣に入った |`, `${TURN_LINE}---:|`,
    ...([['全部', ts], [`Lv${Main.HERO_LV} 以上`, ts.filter(old)], ['止まった手番', stuck]] as const).flatMap(([who, xs]) => (xs.length ? [row(who, xs), row(`${who}: もし止めない設備だったら`, xs.map((t) => t.free))] : [])), '',
    `- 止まった手番: 1局に ${num(stuck.length / games)}（ターピットのある手番の ${pct(stuck.length / ts.length)}）。そのうち、同じランナーが2手番続けて止まった: ${pct(mean(stuck.map((t) => Number(t.again))))}`,
    `- 止めない設備なら隣に入っていた手番のうち、入らずに済ませた（よけた）: ${pct(mean(would.map((t) => Number(!t.enter))))}（${would.length} 手番）`,
    `- 止まった手番のうち、${changed(stuck, (t) => t.free)}`];
}


export interface BombLog { side: 0 | 1; end: 'boom' | 'broken' | 'killed' | 'left'; stolen: boolean; near: boolean; gap: number; hits: number; hero: number; bots: number; builds: number; core: number; aimed: number; caught: number; own: { hits: number; dead: number; hero: number; core: number; fell: boolean } }
export interface BombGame { bombs: BombLog[]; gaps: number[] }
export const coreGap = (E: EngineModule, S: Game, s: Seat, kind: Build['kind'], t: Pos): number => Math.min(...E.blastCells(S, kind, t).filter((c) => S.builds.some((b) => b.kind === 'base' && E.same(b, c) && !E.allied(S, s, b.owner))).map((c) => E.hd(t, c)));
export function countBombs({ E, S, mark }: Watched, out: BombGame): Counter {
  const logs = new Map<number, BombLog>(), last: (number | null)[] = [null, null], bombs = () => S.builds.filter((b) => E.isBlast(b.kind));
  let aimed = new Map<number, number[]>();
  return {
    turn: (seat) => { aimed = new Map(bombs().filter((b) => E.spawnIn(b) === 1 && b.owner !== seat).map((b) => [b.id, E.blastTargets(S, b).filter((e) => e.kind === 'guard' && !e.auto && !E.allied(S, b.owner, e.owner)).map((e) => e.id)] as const)); },
    act: () => {
      const was = new Map(bombs().map((b) => [b.id, b.owner])), fxN = S.fxN;
      return () => {
        const fx = S.fx.filter((f) => f.n > fxN), now = new Map(bombs().map((b) => [b.id, b]));
        for (const b of now.values()) {
          if (!logs.has(b.id)) {
            const gap = coreGap(E, S, b.owner, b.kind, b), log: BombLog = { side: b.owner === mark ? 0 : 1, end: 'left', stolen: false, near: gap < Infinity, gap, hits: 0, hero: 0, bots: 0, builds: 0, core: 0, aimed: 0, caught: 0, own: { hits: 0, dead: 0, hero: 0, core: 0, fell: false } };
            logs.set(b.id, log);
            out.bombs.push(log);
            if (last[b.owner] !== null) out.gaps.push((S.turn - last[b.owner]!) / 2);
            last[b.owner] = S.turn;
          } else if (was.get(b.id) !== b.owner) logs.get(b.id)!.stolen = true;
        }
        for (const id of was.keys()) {
          if (now.has(id)) continue;
          const log = logs.get(id)!, at = fx.findIndex((f) => f.id === id && f.killed), self = fx[at];
          if (!E.isBlast(self.card) || self.from) { log.end = self.card === 'kill' ? 'killed' : 'broken'; continue; }
          log.end = 'boom';
          const next = fx.findIndex((f, k) => k > at && f.card !== 'backlash' && (f.card !== self.card || !f.from)), all = fx.slice(at + 1, next < 0 ? fx.length : next), who = aimed.get(id) ?? [];
          const isOwn = (f: { owner: Seat | null }) => E.allied(S, self.by!, f.owner), blast = all.filter((f) => f.card !== 'backlash'), hit = blast.filter((f) => !isOwn(f)), own = blast.filter(isOwn), coreOf = (mine: boolean) => all.filter((f) => f.kind === 'base' && isOwn(f) === mine);
          log.hits = hit.length;
          log.hero = hit.filter((f) => f.kind === 'guard' && !f.auto).length;
          log.bots = hit.filter((f) => f.kind === 'heavy' || f.kind === 'rat' || f.auto).length;
          log.builds = hit.filter((f) => f.kind in E.BUILD && f.kind !== 'base').length;
          log.core = coreOf(false).reduce((n, f) => n + f.dmg, 0);
          log.aimed = who.length;
          log.caught = hit.filter((f) => who.includes(f.id)).length;
          log.own = { hits: own.length, dead: own.filter((f) => f.killed).length, hero: own.filter((f) => f.killed && f.kind === 'guard' && !f.auto).length, core: coreOf(true).reduce((n, f) => n + f.dmg, 0), fell: coreOf(true).some((f) => f.hp <= 0) };
        }
      };
    },
  };
}
export function bombTable(rows: { name: string; games: BombGame[] }[]): string[] {
  const lines = rows.flatMap(({ name, games }) => {
    const bs = games.flatMap((g) => g.bombs.filter((b) => b.side === 0)), share = (f: (b: BombLog) => boolean) => pct(mean(bs.map((b) => Number(f(b))))), booms = bs.filter((b) => b.end === 'boom'), avg = (f: (b: BombLog) => number) => num(mean(booms.map(f))), game = (f: (b: BombLog) => number) => num(booms.reduce((n, b) => n + f(b), 0) / games.length);
    return bs.length ? [`| ${name} | ${num(bs.length / games.length)} | ${share((b) => b.end === 'boom')} | ${share((b) => b.end === 'broken')} | ${share((b) => b.end === 'killed')} | ${share((b) => b.stolen)} | ${share((b) => b.near)} | ${num(mean(bs.filter((b) => b.near).map((b) => b.gap)))} | ${avg((b) => b.hits)} | ${avg((b) => b.hero)} | ${avg((b) => b.bots)} | ${avg((b) => b.builds)} | ${avg((b) => b.core)} | ${game((b) => b.core)} | ${pct(mean(booms.map((b) => Number(!b.hits))))} | ${pct(booms.reduce((n, b) => n + b.caught, 0) / Math.max(1, booms.reduce((n, b) => n + b.aimed, 0)))} | ${num(mean(games.flatMap((g) => g.gaps)))} | ${avg((b) => b.own.hits)} | ${game((b) => b.own.dead)} | ${game((b) => b.own.hero)} | ${game((b) => b.own.core)} | ${pct(booms.filter((b) => b.own.fell).length / games.length)} |`] : [];
  });
  return lines.length ? ['', '## 測る側が置いた爆弾の結末', '',
    '「当たった」から右は、爆発したもの1つあたり（コアは、入ったダメージ。「1局のコア」は、1局に入ったダメージの合計）。「逃げ遅れ」は、爆発の前の敵の手番の始めに届く所にいたランナーのうち、当たった割合。「続けて置くまで」は、同じ席が次に置くまでの自分の手番の数（両方の席）。「自分の」は、爆発させた側が自分で受けた分（「当たった」から「逃げ遅れ」までには入れない。issue #820）', '',
    '| 測る側:相手 | 1局に置いた | 爆発した | 壊された | 緊急シャットダウン | 奪われた | コアに届く所に置いた | そのコアまでの距離 | 当たった | ランナー | bot・ワーム | 設備 | コア | 1局のコア | 1つも当たらない | 逃げ遅れ | 続けて置くまで | 自分のものに当たった | 1局に壊した自分のもの | うちランナー | 1局の自分のコア | 自分のコアを落とした対局 |', `|---|${'---:|'.repeat(21)}`, ...lines] : [];
}


export interface StallGame { turns: number; noCard: number; nothing: number; left: number; longest: number }
export function countStall({ S }: Watched, out: StallGame): Counter {
  let cards = 0, acts = 0, run = 0;
  return {
    turn: () => { cards = 0; acts = 0; },
    act: (seat, a) => {
      if (a.type === 'end') out.left += S.players[seat].energy;
      return () => { if (a.type === 'play') cards++; if (a.type !== 'end') acts++; };
    },
    end: () => {
      out.turns++;
      if (!cards) out.noCard++;
      if (!acts) out.nothing++;
      run = cards ? 0 : run + 1;
      out.longest = Math.max(out.longest, run);
    },
  };
}
export function stallTable(rows: { name: string; games: StallGame[] }[]): string[] {
  const line = ({ name, games }: (typeof rows)[number]) => {
    const sum = (f: (g: StallGame) => number) => games.reduce((n, g) => n + f(g), 0), turns = sum((g) => g.turns);
    return `| ${name} | ${pct(sum((g) => g.noCard) / turns)} | ${pct(sum((g) => g.nothing) / turns)} | ${num(mean(games.map((g) => g.longest)))} | ${pct(mean(games.map((g) => Number(g.longest >= LONG_STALL))))} | ${num(sum((g) => g.left) / turns)} |`;
  };
  return ['', '## 動きの止まった手番（両方の席）', '', `「続いた」は、どちらの席もカードを使わない手番が続いた、1局で一番長いところの手番の数の平均。「${LONG_STALL}手番以上」は、そこまで続いた対戦の割合`, '',
    `| 測る側:相手 | カードを使わない手番 | 何もしない手番 | 続いた | ${LONG_STALL}手番以上 | 余った CPU |`, '|---|---:|---:|---:|---:|---:|', ...rows.map(line)];
}
const LONG_STALL = 6;


export interface RansomLog { side: 0 | 1; lead: number; won: number; end: 'broken' | 'killed' | 'left'; stolen: boolean; near: boolean; turns: number; own: number; foe: number; last: boolean }
const RANSOM_NEAR = 2;
export interface PressLog { lead: number; on: boolean; dmg: number }
export function countRansoms({ E, S, mark }: Watched, out: RansomLog[], press: PressLog[]): Counter {
  const logs = new Map<number, { log: RansomLog; by: Seat; from: number }>(), now = () => S.builds.filter((b) => b.kind === 'ransomware'), hp = (s: Seat) => E.baseOf(S, s).hp;
  let push: PressLog = { lead: 0, on: false, dmg: 0 };
  return {
    turn: (seat) => { push = { lead: hp(seat) - hp(1 - seat), on: now().length > 0, dmg: 0 }; press.push(push); },
    act: (seat) => {
      const was = now().map((b) => ({ b, owner: b.owner })), fxN = S.fxN;
      return (before, after) => {
        const fx = S.fx.filter((f) => f.n > fxN), left = now(), news = left.filter((b) => !logs.has(b.id));
        for (const b of news) {
          const log: RansomLog = { side: b.owner === mark ? 0 : 1, lead: hp(b.owner) - hp(1 - b.owner), won: 0, end: 'left', stolen: false, near: false, turns: 0, own: 0, foe: 0, last: false };
          logs.set(b.id, { log, by: b.owner, from: S.turn });
          out.push(log);
        }
        push.dmg += coreHits(E, fx, seat);
        for (const f of fx) if (f.card === 'ransomware') {
          const { log, by } = logs.get([...was.map((x) => x.b), ...news].find((b) => E.same(b, f.from!))!.id)!;
          if (f.owner === by) log.own += f.dmg; else log.foe += f.dmg;
          if (f.owner !== by && f.hp <= 0) log.last = true;
        }
        for (const { b, owner } of was) {
          const { log, by, from } = logs.get(b.id)!, kept = left.includes(b);
          log.turns = S.turn - from;
          if (kept && b.owner !== owner) log.stolen = true;
          if (by !== seat && before && after && !E.same(before, after) && E.hd(after, b) <= RANSOM_NEAR) log.near = true;
          if (!kept) log.end = ['kill', 'forkbomb'].includes(fx.find((f) => f.id === b.id && f.killed)?.card ?? '') ? 'killed' : 'broken';
        }
      };
    },
  };
}
const coreHits = (E: EngineModule, fx: Fx[], seat: Seat): number => fx.reduce((n, f) => n + (f.kind === 'base' && f.owner !== seat && !['ransomware', 'backlash'].includes(f.card ?? '') && !(E.isBlast(f.card) && f.by !== seat) ? f.dmg : 0), 0);
const LEADS: [number, string][] = [[20, '20以上 多い'], [10, '10〜19 多い'], [1, '1〜9 多い'], [0, '同じ'], [-9, '1〜9 少ない'], [-19, '10〜19 少ない'], [-Infinity, '20以上 少ない']];
export function pressTable(rows: { name: string; games: PressLog[][] }[]): string[] {
  const all = rows.map(({ name, games }) => ({ name, xs: games.flat() })).filter((r) => r.xs.length), bands: [string, number, number][] = [['10以上 リード', 10, Infinity], ['1〜9 リード', 1, 9], ['同じ', 0, 0], ['1〜9 負け', -9, -1], ['10以上 負け', -Infinity, -10]];
  if (!all.length) return [];
  const cell = (xs: PressLog[]) => (xs.length ? `${num(mean(xs.map((x) => x.dmg)))}（${xs.length}）` : '－');
  return ['', '1手番に、自分の攻撃で敵のコアサーバーへ入れたダメージ（ランサムウェアと、ランナーが倒れた反動の分は入れない。かっこは手番の数）。列は、手番の始めのコアサーバーの耐久の差', '',
    `| 測る側:相手 | 盤にランサムウェア | ${bands.map(([n]) => n).join(' | ')} |`, `|---|---|${'---:|'.repeat(bands.length)}`,
    ...all.flatMap(({ name, xs }) => [true, false].map((on) => `| ${name} | ${on ? 'ある' : 'ない'} | ${bands.map(([, a, b]) => cell(xs.filter((x) => x.on === on && x.lead >= a && x.lead <= b))).join(' | ')} |`))];
}
export function ransomTable(rows: { name: string; games: RansomLog[][] }[]): string[] {
  const all = rows.map(({ name, games }) => ({ name, games: games.length, xs: games.flat() })).filter((r) => r.xs.length);
  if (!all.length) return [];
  const share = (xs: RansomLog[], f: (x: RansomLog) => boolean) => pct(mean(xs.map((x) => Number(f(x))))), avg = (xs: RansomLog[], f: (x: RansomLog) => number) => num(mean(xs.map(f)));
  return ['', '## 置いたランサムウェアの結末（両方の席）', '', `「来た」は、置いた後に、敵のランナーが${RANSOM_NEAR}マス以内へ動いてきた割合。「止めを刺した」は、ランサムウェアのダメージで敵のコアサーバーが落ちた割合`, '',
    '| 測る側:相手 | 1局に置いた | 攻撃で壊された | カードで壊された | 奪われた | 決着まで残った | 来た | 盤にあった手番 | 自分のコア | 敵のコア | 止めを刺した |', `|---|${'---:|'.repeat(10)}`,
    ...all.map(({ name, games, xs }) => `| ${name} | ${num(xs.length / games)} | ${share(xs, (x) => x.end === 'broken')} | ${share(xs, (x) => x.end === 'killed')} | ${share(xs, (x) => x.stolen)} | ${share(xs, (x) => x.end === 'left')} | ${share(xs, (x) => x.near)} | ${avg(xs, (x) => x.turns)} | ${avg(xs, (x) => x.own)} | ${avg(xs, (x) => x.foe)} | ${share(xs, (x) => x.last)} |`), '',
    '置いたときの、コアサーバーの耐久の差（置いた側 − 敵）ごとの、置いた側の勝率（かっこは置いた数）', '',
    `| 測る側:相手 | ${LEADS.map(([, n]) => n).join(' | ')} |`, `|---|${'---:|'.repeat(LEADS.length)}`,
    ...all.map(({ name, xs }) => `| ${name} | ${LEADS.map(([min], i) => { const ys = xs.filter((x) => x.lead >= min && (i === 0 || x.lead < LEADS[i - 1][0])); return ys.length ? `${pct(mean(ys.map((x) => x.won)))}（${ys.length}）` : '－'; }).join(' | ')} |`)];
}


export interface SwapLog { side: 0 | 1; build: boolean; own: boolean; core: boolean; dmg: number }
export function countSwaps({ E, S, mark }: Watched, out: SwapLog[]): Counter {
  let dmg = 0, mine: SwapLog[] = [];
  const beside = (s: Seat, u: Unit | undefined) => !!u && S.builds.some((b) => b.kind === 'base' && E.isEnemy(S, s, b.owner) && E.hd(u, b) === 1);
  return {
    turn: () => { dmg = 0; mine = []; },
    act: (seat, a) => {
      const fxN = S.fxN, e = a.type === 'play' && S.players[seat].hand.find((c) => c.uid === a.card)?.id === 'swap' ? E.pieceAt(S, a.targets[1]) : undefined;
      return (before, after) => {
        dmg += coreHits(E, S.fx.filter((f) => f.n > fxN), seat);
        if (!e) return;
        const moved = !!before && !!after && !E.same(before, after), log: SwapLog = { side: seat === mark ? 0 : 1, build: moved && !!E.BUILD[e.kind], own: e.owner === seat, core: moved && beside(seat, after) && !beside(seat, before), dmg: 0 };
        mine.push(log);
        out.push(log);
      };
    },
    end: () => { for (const x of mine) x.dmg = dmg; },
  };
}
export function swapTable(rows: { name: string; games: SwapLog[][] }[]): string[] {
  const lines = rows.flatMap(({ name, games }) => {
    const xs = games.flatMap((g) => g.filter((x) => x.side === 0)), per = (f: (x: SwapLog) => boolean) => num(xs.filter(f).length / games.length), hit = (f: (x: SwapLog) => boolean) => { const ys = xs.filter(f); return ys.length ? num(mean(ys.map((x) => x.dmg))) : '－'; };
    return xs.length ? [`| ${name} | ${per(() => true)} | ${per((x) => x.build && !x.own)} | ${per((x) => x.build && x.own)} | ${per((x) => x.core)} | ${per((x) => x.core && x.build && !x.own)} | ${per((x) => x.core && x.build && x.own)} | ${hit((x) => x.core)} | ${hit((x) => x.core && x.build)} | ${hit((x) => !x.core)} |`] : [];
  });
  return lines.length ? ['', '## 測る側が使ったアドレス交換', '', '「1局に」は、1局あたりの回数。「コアの隣へ」は、入れ替わって敵のコアサーバーの隣へ入った回数（前から隣にいたのは数えない）。「コアに」は、使った手番に自分の攻撃で敵のコアサーバーに入れたダメージの、1回あたりの平均（手番の終わりの侵入も入る）', '',
    '| 測る側:相手 | 1局に使った | 敵の設備と | 自分の設備と | コアの隣へ | うち敵の設備と | うち自分の設備と | 隣へ入った手番に、コアに | うち設備と | 入らなかった手番に、コアに |', `|---|${'---:|'.repeat(9)}`, ...lines] : [];
}
