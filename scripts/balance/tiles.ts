import { parseArgs } from 'node:util';
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import type { Action, CardId, Game, Pos, Seat, StageId } from '../../src/engine.ts';
import * as Main from '../../src/engine.ts';
import type { CpuLevel } from '../../src/cpu.ts';
import { swapCard } from './check.ts';
import { SAMPLE_DECKS } from './decks.ts';
import { prepareDir, importFrom, removeDir } from './patch.ts';
import type { CpuModule } from './patch.ts';
import { parseRules } from './rules.ts';
import type { EngineModule } from './stats.ts';
import { reportPath, writeReport, outHelp, progressStep } from './report.ts';
import { finishTurn, mean, pct } from './turn.ts';

const MAX_ACTIONS_PER_TURN = 100;
const MAX_FAILS = 5;
const READ_TURNS = 6;

export interface TileSide { rules: string[]; read: CardId[] | null; ahead: number; blind: boolean }
export function parseTileSide(text: string): TileSide {
  const side: TileSide = { rules: [], read: null, ahead: READ_TURNS, blind: false };
  for (const x of text.split('+')) {
    const [name, ...kinds] = x.split('.'), m = /^(read|blind)(\d*)$/.exec(name);
    if (m) { side.read = kinds.length ? kinds as CardId[] : (Object.keys(Main.BUILD) as CardId[]); side.blind = m[1] === 'blind'; if (m[2]) side.ahead = Number(m[2]); }
    else if (name !== 'now') side.rules.push(...parseRules([name]));
  }
  return side;
}
export interface TileTask { row: number; stage: StageId; seed: number; mark: Seat; deck: CardId[] }
export interface TileRead { stage: StageId; seed: number; seat: Seat; id: CardId; card: number; tiles: { q: number; r: number; v: number }[]; S: Game }
export interface TileGame { score: number; turns: number; limit: boolean; placed: number; thinks: [number, number, number][]; reads: TileRead[] }

function redraw(T: Game, x: Seat, salt: number): void {
  const p = T.players[x], n = p.hand.length, all = [...p.hand, ...p.drawPile], step = (i: number) => (i * 7 + 3 * salt) % all.length;
  const mixed = [...new Set([...all.map((_, i) => all[step(i)]), ...all])];
  p.hand = mixed.splice(-n, n); p.drawPile = mixed;
}
function readTile(E: EngineModule, cpu: CpuModule, S: Game, s: Seat, card: number, t: Pos, side: TileSide, shuffles: number): number {
  let sum = 0;
  for (let k = 0; k < shuffles; k++) {
    const T = E.copyGame(S);
    for (const p of T.players) { p.drawPile.reverse(); p.drawPile.push(...p.drawPile.splice(0, Math.floor((k * p.drawPile.length) / shuffles))); }
    if (side.blind) T.players.forEach((_, x) => { if (E.isEnemy(T, s, x)) redraw(T, x, k); });
    if (!E.applyAction(T, s, { type: 'play', card, targets: [t] }).ok) return -Infinity;
    if (!T.result && T.cur === s) finishTurn(E, cpu, T, s);
    for (let i = 0; i < side.ahead && !T.result; i++) finishTurn(E, cpu, T, T.cur);
    sum += Math.max(-300, Math.min(300, cpu.evaluate(T, s)));
  }
  return sum / shuffles;
}
export function playTiles(E: EngineModule, cpus: [CpuModule, CpuModule], sides: [TileSide, TileSide], level: CpuLevel, shuffles: number, t: TileTask): TileGame {
  const S = E.createGame(t.seed, { stage: t.stage, decks: [t.deck, t.deck] }), thinks: TileGame['thinks'] = [[0, 0, 0], [0, 0, 0]], reads: TileRead[] = [];
  let turn = -1, count = 0, failed = new Set<string>(), placed = 0;
  while (!S.result) {
    if (S.turn !== turn) { turn = S.turn; count = 0; failed = new Set(); }
    const seat = S.cur, k = seat === t.mark ? 0 : 1, cpu = cpus[k], t0 = performance.now();
    let a: Action = count++ >= MAX_ACTIONS_PER_TURN || failed.size >= MAX_FAILS ? { type: 'end' } : cpu.chooseAction(E.viewFor(S, seat), failed, level) ?? { type: 'end' };
    const ms = performance.now() - t0, th = thinks[k];
    th[0] += ms; th[1]++; th[2] = Math.max(th[2], ms);
    const uid = a.type === 'play' ? a.card : null, id = S.players[seat].hand.find((c) => c.uid === uid)?.id;
    if (a.type === 'play' && id && E.BUILD[id]) {
      if (sides[k].read?.includes(id)) {
        const card = a.card, open = E.legalTargets(S, seat, card, []), tiles = open.map((x) => ({ q: x.q, r: x.r, v: open.length > 1 ? readTile(E, cpu, S, seat, card, { q: x.q, r: x.r }, sides[k], shuffles) : 0 }));
        if (open.length > 1) reads.push({ stage: t.stage, seed: t.seed, seat, id, card, tiles, S: { ...E.copyGame(S), logs: [], fx: [] } });
        const best = tiles.reduce((x, y) => (y.v > x.v ? y : x));
        a = { type: 'play', card, targets: [{ q: best.q, r: best.r }] };
      }
      if (k === 0) placed++;
    }
    if (!E.applyAction(S, seat, a).ok) {
      if (a.type === 'end') throw new Error(`種 ${t.seed}: 手番を終えられませんでした`);
      failed.add(JSON.stringify(a));
    }
  }
  const wins = E.winnersOf(S, S.result);
  return { score: wins.length ? Number(wins.includes(t.mark)) : 0.5, turns: S.turn, limit: S.result.reason === 'turn_limit', placed, thinks, reads };
}

export function tileDeck(i: number, extra: CardId[], base: CardId[] = Main.DECK): CardId[] {
  const slots = base.map((_, k) => k).filter((k) => !Main.BUILD[base[k]]), n = slots.length, k = Math.floor(i / 2);
  return extra.reduce((d, id, c) => swapCard(d, slots[(k + c) % n], id), [...base]);
}

interface WorkerJob { sides: [TileSide, TileSide][]; dirs: [string | null, string | null][]; level: CpuLevel; shuffles: number; tileJobs: TileTask[] }
if (!isMainThread && workerData?.tileJobs) {
  const { sides, dirs, level, shuffles, tileJobs } = workerData as WorkerJob, { E } = await importFrom(null), cpus = new Map<string | null, CpuModule>();
  for (const d of new Set(dirs.flat())) cpus.set(d, (await importFrom(d)).cpu);
  for (const t of tileJobs) parentPort!.postMessage({ row: t.row, i: t.seed + 1e6 * Object.keys(Main.STAGES).indexOf(t.stage), g: playTiles(E, [cpus.get(dirs[t.row][0])!, cpus.get(dirs[t.row][1])!], sides[t.row], level, shuffles, t) });
}

async function main() {
  const { values } = parseArgs({
    options: {
      rows: { type: 'string', default: 'now:firsttile,read:now' },
      deck: { type: 'string', default: 'standard' },
      extra: { type: 'string', default: '' },
      level: { type: 'string', default: 'normal' },
      shuffles: { type: 'string', default: '1' },
      stage: { type: 'string', default: 'all' },
      games: { type: 'string', short: 'g', default: '100' },
      seed: { type: 'string', short: 's', default: '1' },
      jobs: { type: 'string', short: 'j', default: String(Math.max(1, availableParallelism() - 1)) },
      reads: { type: 'boolean' },
      out: { type: 'string', default: reportPath('tiles') },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(`使い方: npm run balance:tiles -- [--rows now:firsttile,read:now] [--deck standard] [--extra tarpit,timebomb,balancer] [--level normal] [--stage all|standard,...] [--games 100] [--seed 1] [--jobs N] [--out 表.md]
  コンピュータが設備を置くマスの選び方（issue #704）を、席ごとに変えて対戦させる。ルールは今のまま。測る側の席は1局ごとに入れ替える。両方の席とも同じ山札
  --rows   測る側:相手。now（今のコンピュータ）か、scripts/balance/rules.ts の名前（+ で重ねる。一覧は --rules）。
           read は、置くたびに、この先の${READ_TURNS}手番を打たせてみて、一番良いマスに置く（read2.tower.c2 のように、読む手番の数と、読む設備を変えられる）。blind は、相手の手札を見ないで（山札に戻して）読む
  --deck   山札（${Object.keys(SAMPLE_DECKS).join('・')}。scripts/balance/decks.ts。両方の席）
  --extra  その山札の、設備でない枠と替えて入れるカード（, でつなぐ。両方の席）
  --level  コンピュータの強さ
  --shuffles  read が、山札の順を何通り変えて打たせてみるか
  --games  行ごとの、ステージごとの局数
  --reads  read が読んだマスごとの点数を、--out と同じ名前の .json に、1行に1回ずつ書く
${outHelp('tiles')}`);
    return;
  }
  const names = values.rows.split(','), rows = names.map((x) => x.split(':').map(parseTileSide) as [TileSide, TileSide]);
  if (rows.some((r) => r.length !== 2)) throw new Error('--rows は 測る側:相手 を , でつなぎます');
  const games = Number(values.games), seed0 = Number(values.seed), extra = values.extra.split(',').filter(Boolean) as CardId[], level = values.level as CpuLevel;
  const sample = SAMPLE_DECKS[values.deck];
  if (!sample) throw new Error(`--deck は ${Object.keys(SAMPLE_DECKS).join('・')} のどれかです`);
  const stages = values.stage === 'all' ? Main.balanceStageIdsFor('duel') : values.stage.split(',').map((x) => Main.parseStage(x)!);
  const dirOf = new Map<string, string>();
  try {
    const dirs = rows.map((r) => r.map(({ rules }) => {
      if (!rules.length) return null;
      const k = rules.join('+');
      if (!dirOf.has(k)) dirOf.set(k, prepareDir([], rules));
      return dirOf.get(k)!;
    }) as [string | null, string | null]);
    const jobs = rows.flatMap((_, row) => stages.flatMap((stage) => Array.from({ length: games }, (_x, i): TileTask => ({ row, stage, seed: seed0 + i, mark: (seed0 + i) % 2 ? 0 : 1, deck: tileDeck(i, extra, sample.deck ?? undefined) }))));
    const n = Math.min(Math.max(1, Number(values.jobs)), jobs.length), got = rows.map((): { i: number; g: TileGame }[] => []);
    let done = 0;
    await Promise.all(Array.from({ length: n }, (_, k) => new Promise<void>((resolve, reject) => {
      const w = new Worker(new URL(import.meta.url), { workerData: { sides: rows, dirs, level, shuffles: Number(values.shuffles), tileJobs: jobs.filter((_x, i) => i % n === k) } satisfies WorkerJob });
      w.on('message', ({ row, i, g }: { row: number; i: number; g: TileGame }) => { got[row].push({ i, g }); if (progressStep(++done, jobs.length)) process.stderr.write(`${done}/${jobs.length} 局\n`); });
      w.on('error', reject);
      w.on('exit', (code) => (code ? reject(new Error(`子スレッドが ${code} で終わりました`)) : resolve()));
    })));
    const out = got.map((r) => r.sort((a, b) => a.i - b.i).map((x) => x.g)), per = games * stages.length;
    const think = (gs: TileGame[], k: 0 | 1) => `${(gs.reduce((a, g) => a + g.thinks[k][0], 0) / gs.reduce((a, g) => a + g.thinks[k][1], 0)).toFixed(2)} / ${Math.max(...gs.map((g) => g.thinks[k][2])).toFixed(0)}`;
    const md = [
      '# 設備を置くマスの選び方（npm run balance:tiles）', '',
      `ルールの版 ${Main.RULE_VERSION}、コンピュータの強さ ${level}、山札「${sample.name}」、足したカード ${extra.join('・') || 'なし'}、行ごとに ${per} 局（勝率の標準偏差 ${(50 / Math.sqrt(per)).toFixed(1)} ポイント、種 ${seed0} から）`, '',
      '| 測る側:相手 | 測る側の勝率 | 決着の手番 | 手番の上限まで | 測る側が置いた設備 | 1手を選ぶ時間の平均 / 最大（ミリ秒。測る側） | 同（相手） |', '|---|---:|---:|---:|---:|---:|---:|',
      ...names.map((name, k) => `| ${name} | ${pct(mean(out[k].map((g) => g.score)))} | ${mean(out[k].map((g) => g.turns)).toFixed(1)} | ${pct(mean(out[k].map((g) => Number(g.limit))))} | ${mean(out[k].map((g) => g.placed)).toFixed(2)} | ${think(out[k], 0)} | ${think(out[k], 1)} |`),
    ].join('\n');
    writeReport(values.out, md);
    if (values.reads) writeFileSync(values.out.replace(/(\.md)?$/, '.json'), out.flat().flatMap((g) => g.reads).map((x) => JSON.stringify(x)).join('\n'));
    console.log(md);
  } finally {
    for (const d of dirOf.values()) removeDir(d);
  }
}

if (isMainThread && process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e: Error) => { console.error(e.message); process.exit(1); });
}
