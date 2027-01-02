import { parseArgs } from 'node:util';
import { availableParallelism } from 'node:os';
import { isMainThread, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import type { Action, CardId, Seat, StageId } from '../../src/engine.ts';
import * as Main from '../../src/engine.ts';
import type { CpuLevel } from '../../src/cpu.ts';
import { SAMPLE_DECKS } from './decks.ts';
import { withDeep } from './level.ts';
import { prepareDir, importFrom, removeDir } from './patch.ts';
import type { CpuModule } from './patch.ts';
import { parseRules } from './rules.ts';
import { runPool, servePool } from './side.ts';
import type { EngineModule } from './stats.ts';
import { reportPath, writeReport, outHelp, progressStep } from './report.ts';
import { mean, num, pct } from './turn.ts';
import { tileDeck } from './tiles.ts';

const MAX_ACTIONS_PER_TURN = 100;
const MAX_FAILS = 5;
const LATE = [21, 30];

export interface SaverSide { rules: string[]; none: boolean }
export function parseSaverSide(text: string): SaverSide {
  const names = text.split('+').filter((x) => x !== 'now');
  return { rules: parseRules(names.filter((x) => x !== 'none')), none: names.includes('none') };
}
export interface SaverTask { row: number; stage: StageId; seed: number; mark: Seat; deck: CardId[] }
export interface SaverSeat { hits: [cpu: number, core: boolean][]; finish: boolean; left: number[]; think: [number, number, number] }
export interface SaverGame { score: number; turns: number; limit: boolean; seats: [SaverSeat, SaverSeat] }

export function playSaver(E: EngineModule, cpus: [CpuModule, CpuModule], sides: [SaverSide, SaverSide], level: CpuLevel, t: SaverTask): SaverGame {
  const S = E.createGame(t.seed, { stage: t.stage, decks: [t.deck, t.deck] }), fresh = (): SaverSeat => ({ hits: [], finish: false, left: [], think: [0, 0, 0] }), seats: [SaverSeat, SaverSeat] = [fresh(), fresh()];
  let turn = -1, count = 0, failed = new Set<string>();
  while (!S.result) {
    if (S.turn !== turn) { turn = S.turn; count = 0; failed = new Set(); }
    const seat = S.cur, k = seat === t.mark ? 0 : 1, p = S.players[seat], out = seats[k], V = E.viewFor(S, seat);
    if (sides[k].none) V.players[seat].hand = V.players[seat].hand.filter((c) => c.id !== 'brute');
    const t0 = performance.now(), a: Action = count++ >= MAX_ACTIONS_PER_TURN || failed.size >= MAX_FAILS ? { type: 'end' } : cpus[k].chooseAction(V, failed, level) ?? { type: 'end' }, ms = performance.now() - t0;
    out.think[0] += ms; out.think[1]++; out.think[2] = Math.max(out.think[2], ms);
    if (a.type === 'end') {
      if (turn >= LATE[0] && turn <= LATE[1]) out.left.push(p.energy);
      if (sides[k].none) { p.discard.push(...p.hand.filter((c) => c.id === 'brute')); p.hand = p.hand.filter((c) => c.id !== 'brute'); }
    }
    const brute = a.type === 'play' && p.hand.find((c) => c.uid === a.card)?.id === 'brute' ? E.pieceAt(S, a.targets[1])!.kind : null, energy = p.energy;
    if (!E.applyAction(S, seat, a).ok) {
      if (a.type === 'end') throw new Error(`種 ${t.seed}: 手番を終えられませんでした`);
      failed.add(JSON.stringify(a));
      continue;
    }
    if (brute) { out.hits.push([energy - p.energy, brute === 'base']); if (S.result) out.finish = true; }
  }
  const wins = E.winnersOf(S, S.result);
  return { score: wins.length ? Number(wins.includes(t.mark)) : 0.5, turns: S.turn, limit: S.result.reason === 'turn_limit', seats };
}

interface SaverJob { t: SaverTask; sides: [SaverSide, SaverSide]; dirs: [string | null, string | null]; level: CpuLevel }
if (!isMainThread && workerData?.saverGames) {
  const { E } = await importFrom(null), cpus = new Map<string | null, CpuModule>();
  const cpuOf = async (d: string | null) => { if (!cpus.has(d)) cpus.set(d, (await importFrom(d)).cpu); return cpus.get(d)!; };
  servePool(async ({ t, sides, dirs, level }: SaverJob) => playSaver(E, [await cpuOf(dirs[0]), await cpuOf(dirs[1])], sides, level, t));
}

async function main() {
  const { values } = parseArgs({
    options: {
      rows: { type: 'string', default: 'now:none,now:now' },
      deck: { type: 'string', default: 'standard' },
      extra: { type: 'string', default: 'brute' },
      level: { type: 'string', default: 'normal' },
      stage: { type: 'string', default: 'all' },
      games: { type: 'string', short: 'g', default: '100' },
      seed: { type: 'string', short: 's', default: '1' },
      jobs: { type: 'string', short: 'j', default: String(Math.max(1, availableParallelism() - 1)) },
      out: { type: 'string', default: reportPath('saver') },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(`使い方: npm run balance:saver -- [--rows now:none,cpu.SAVE_CPU=0:now] [--deck standard] [--extra brute,brute] [--level normal] [--stage all|standard,...] [--games 100] [--seed 1] [--jobs N] [--out 表.md]
  CPU を貯めて「総当たり攻撃」で決める打ち方（issue #745）を、席ごとにコンピュータの考え方を変えて対戦させて測る。測る側の席は1局ごとに入れ替える。両方の席とも同じ山札
  --rows   測る側:相手。now（今のコンピュータ）、none（総当たり攻撃を使えない。引いたら手番の終わりに捨てる）、scripts/balance/rules.ts の名前、cpu.名前=数（src/cpu.ts の定数を変える）。+ で重ねる
  --deck   山札（${Object.keys(SAMPLE_DECKS).join('・')}。scripts/balance/decks.ts）
  --extra  その山札の、設備でない枠と替えて入れるカード（, でつなぐ。無しなら ""）
  --level  コンピュータの強さ
  --games  行ごとの、ステージごとの局数
${outHelp('saver')}`);
    return;
  }
  const names = values.rows.split(','), rows = names.map((x) => x.split(':').map(parseSaverSide) as [SaverSide, SaverSide]);
  if (rows.some((r) => r.length !== 2)) throw new Error('--rows は 測る側:相手 を , でつなぎます');
  const games = Number(values.games), seed0 = Number(values.seed), extra = values.extra.split(',').filter(Boolean) as CardId[], level = values.level as CpuLevel, sample = SAMPLE_DECKS[values.deck];
  if (!sample) throw new Error(`--deck は ${Object.keys(SAMPLE_DECKS).join('・')} のどれかです`);
  const stages = values.stage === 'all' ? Main.balanceStageIdsFor('duel') : values.stage.split(',').map((x) => Main.parseStage(x)!);
  const dirOf = new Map<string, string>();
  try {
    const dirs = rows.map((r) => r.map(({ rules }) => {
      const all = withDeep([level], rules), k = all.join('+');
      if (!all.length) return null;
      if (!dirOf.has(k)) dirOf.set(k, prepareDir([], all));
      return dirOf.get(k)!;
    }) as [string | null, string | null]);
    const jobs = rows.flatMap((sides, row) => stages.flatMap((stage) => Array.from({ length: games }, (_x, i): SaverJob => ({ t: { row, stage, seed: seed0 + i, mark: (seed0 + i) % 2 ? 0 : 1, deck: tileDeck(i, extra, sample.deck ?? undefined) }, sides, dirs: dirs[row], level }))));
    const got = rows.map((): SaverGame[] => []);
    let done = 0;
    await runPool<SaverJob, SaverGame>(new URL(import.meta.url), { saverGames: true }, jobs, Number(values.jobs), (i, g) => { got[jobs[i].t.row].push(g); if (progressStep(++done, jobs.length)) process.stderr.write(`${done}/${jobs.length} 局\n`); });
    const per = games * stages.length;
    const seatCells = (gs: SaverGame[], k: 0 | 1) => {
      const xs = gs.map((g) => g.seats[k]), hits = xs.flatMap((x) => x.hits), sum = (i: 0 | 1) => xs.reduce((n, x) => n + x.think[i], 0);
      return `${num(hits.length / per)}回・CPU ${num(mean(hits.map((h) => h[0])))}・${pct(mean(hits.map((h) => Number(h[1]))))} | ${pct(mean(xs.map((x) => Number(x.finish))))} | ${num(mean(xs.flatMap((x) => x.left)))} | ${(sum(0) / sum(1)).toFixed(2)} / ${Math.max(...xs.map((x) => x.think[2])).toFixed(0)}`;
    };
    const heads = ['総当たり攻撃（1局の回数・1回の CPU・コアサーバーに当てた割合）', '総当たり攻撃で決めた', `${LATE.join('〜')}手番目の終わりに残した CPU`, '1手を選ぶ時間の平均 / 最大（ミリ秒）'];
    const md = [
      '# CPU を貯めて「総当たり攻撃」で決める打ち方（npm run balance:saver）', '',
      `ルールの版 ${Main.RULE_VERSION}、コンピュータの強さ ${level}、山札「${sample.name}」、足したカード ${extra.join('・') || 'なし'}、行ごとに ${per} 局（勝率の標準偏差 ${(50 / Math.sqrt(per)).toFixed(1)} ポイント、種 ${seed0} から）`, '',
      `| 測る側:相手 | 測る側の勝率 | 決着の手番 | 手番の上限まで | ${heads.map((h) => `測る側: ${h}`).join(' | ')} | ${heads.map((h) => `相手: ${h}`).join(' | ')} |`, `|---|${'---:|'.repeat(11)}`,
      ...names.map((name, k) => `| ${name} | ${pct(mean(got[k].map((g) => g.score)))} | ${mean(got[k].map((g) => g.turns)).toFixed(1)} | ${pct(mean(got[k].map((g) => Number(g.limit))))} | ${seatCells(got[k], 0)} | ${seatCells(got[k], 1)} |`),
    ].join('\n');
    writeReport(values.out, md);
    console.log(md);
  } finally {
    for (const d of dirOf.values()) removeDir(d);
  }
}

if (isMainThread && process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e: Error) => { console.error(e.message); process.exit(1); });
}
