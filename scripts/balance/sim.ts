import { parseArgs } from 'node:util';
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { parseSets, prepareDir, importFrom, removeDir, SET_HELP } from './patch.ts';
import { recorder, summarize, report } from './stats.ts';
import type { EngineModule, GameRecord } from './stats.ts';
import type { CpuModule } from './patch.ts';
import type { Action, GameOpts, Seat, StageId, TurnLimit } from '../../src/engine.ts';
import { balanceStageIdsFor, stageIdsFor, STAGES, parseStage, turnLimitName, parseCoreHp, CORE_HPS, DEFAULT_STAGE, TURN_LIMIT, TURN_LIMITS } from '../../src/engine.ts';
import type { CpuLevel } from '../../src/cpu.ts';
import { DEEP, SIM_LEVELS, withDeep } from './level.ts';
import { parseLimitArg } from './limits.ts';
import { SAMPLE_DECKS, parseDeckPair, deckReport, deckTally } from './decks.ts';
import { outHelp, progressStep, reportPath, writeReport } from './report.ts';

const MAX_ACTIONS_PER_TURN = 100;
const MAX_FAILS = 5;
const MAX_TURNS = 300;

export interface Board { stage?: StageId; turnLimit?: TurnLimit | null; coreHp?: number; nests?: boolean; worms?: boolean }

export function parseStages(value: string): StageId[] {
  if (value === 'all') return balanceStageIdsFor('duel');
  const ids = value.split(',').map((x) => parseStage(x));
  if (ids.some((x) => !x)) throw new Error(`--stage は ${stageIdsFor('duel').join('・')}・all のどれかです`);
  return ids as StageId[];
}

export interface SimMove { seat: Seat; action: Action }
export type SimRecord = GameRecord & { levels: CpuLevel[]; think: number[][]; opts: GameOpts; moves: SimMove[]; deckNames?: string[] };

export function playGame(E: EngineModule, cpu: CpuModule, seed: number, deck = 'human', levels: CpuLevel[] = [cpu.DEFAULT_CPU_LEVEL, cpu.DEFAULT_CPU_LEVEL], board: Board = {}): SimRecord {
  const opts: GameOpts = { cpuSeats: deck === 'cpu' ? [0, 1] : [], extraCards: levels.map((lv) => [...cpu.LEVEL_CARDS[lv]]), ...board };
  return simGame(E, cpu, seed, opts, levels);
}

export function playDecks(E: EngineModule, cpu: CpuModule, seed: number, names: string[], board: Board = {}): SimRecord {
  const level = cpu.DEFAULT_CPU_LEVEL;
  const opts: GameOpts = { extraCards: names.map(() => [...cpu.LEVEL_CARDS[level]]), decks: names.map((x) => SAMPLE_DECKS[x].deck), ...board };
  return { ...simGame(E, cpu, seed, opts, [level, level]), deckNames: names };
}

export function simGame(E: EngineModule, cpu: CpuModule, seed: number, given: GameOpts, levels: CpuLevel[]): SimRecord {
  const opts: GameOpts = { nests: !!E.NESTS, worms: !!E.NEST_WORMS, ...given };
  const S = E.createGame(seed, opts);
  const rec = recorder(E, S);
  const think: number[][] = [[], []];
  const moves: SimMove[] = [];
  let turn = -1, count = 0, failed = new Set<string>();
  while (!S.result && S.turn <= (S.turnLimit ?? MAX_TURNS)) {
    if (S.turn !== turn) { turn = S.turn; count = 0; failed = new Set(); }
    const seat = S.cur;
    const t0 = performance.now();
    let action: Action | null = failed.size >= MAX_FAILS || count >= MAX_ACTIONS_PER_TURN ? null : cpu.chooseAction(E.viewFor(S, seat), failed, levels[seat]);
    think[seat].push(performance.now() - t0);
    if (!action) action = { type: 'end' };
    count++;
    if (rec.step(seat, action).ok) moves.push({ seat, action });
    else {
      if (action.type === 'end') throw new Error(`種 ${seed}: 手番を終えられませんでした`);
      failed.add(JSON.stringify(action));
    }
  }
  return { ...rec.game(), levels, think, opts, moves };
}

if (!isMainThread && workerData?.seeds) {
  const { dir, seeds, deck, pair, decks, board } = workerData as { dir: string | null; seeds: number[]; deck: string; pair: CpuLevel[] | null; decks: [string, string] | null; board: Board };
  const { E, cpu } = await importFrom(dir);
  for (const seed of seeds) parentPort!.postMessage(decks ? playDecks(E, cpu, seed, seed % 2 ? decks : [decks[1], decks[0]], board) : playGame(E, cpu, seed, deck, pair ? (seed % 2 ? pair : [pair[1], pair[0]]) : undefined, board));
}

async function main() {
  const { values } = parseArgs({
    options: {
      games: { type: 'string', short: 'n', default: '200' },
      seed: { type: 'string', short: 's', default: '1' },
      deck: { type: 'string', default: 'human' },
      set: { type: 'string', multiple: true, default: [] },
      jobs: { type: 'string', short: 'j', default: String(availableParallelism()) },
      json: { type: 'string' },
      out: { type: 'string', default: reportPath('sim') },
      levels: { type: 'string' },
      decks: { type: 'string' },
      stage: { type: 'string', default: DEFAULT_STAGE },
      'turn-limit': { type: 'string', default: String(TURN_LIMIT) },
      'core-hp': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(`使い方: npm run balance:sim -- [--games 200] [--seed 1] [--deck human|cpu] [--stage standard|all] [--turn-limit 60] [--core-hp 100] [--levels A,B | --decks A,B] [--set KEY=数 ...] [--jobs N] [--json 出力.json] [--out 表.md]
  --games  対戦数。種は --seed から1ずつ増やす（同じ引数なら同じ結果になる）
  --deck   human = 両方の席を人の山札（既定）、cpu = 両方の席をコンピュータの山札（いまは人の山札と同じ）
  --jobs   並列に打つスレッドの数（既定は CPU の数）
  --levels 強さ A,B（${SIM_LEVELS.join('・')}）。A と B を戦わせ、席は1局ごとに入れ替える。既定は両方 normal。strong・max の席は山札に専用カードが入る。${DEEP} は計測だけに使う、ふつうより深く読むもの（scripts/balance/level.ts）
  --decks  山札の見本 A,B（${Object.keys(SAMPLE_DECKS).map((x) => `${x}=${SAMPLE_DECKS[x].name}`).join('・')}）。A と B を両方ふつうのコンピュータで戦わせ、席は1局ごとに入れ替える。中身は scripts/balance/decks.ts
  --stage  ステージ（${stageIdsFor('duel').join('・')}）。all なら全部を順に打つ。既定は ${DEFAULT_STAGE}
  --turn-limit 手番の上限（${TURN_LIMITS.join('・')}・none）。none は上限なし（${MAX_TURNS}手番で打ち切り）。既定は ${TURN_LIMIT}
  --core-hp コアサーバーの耐久（${CORE_HPS.join('・')}）。既定は src/engine.ts の BASE_HP（--set BASE_HP=数 も効く）
  --json   集計と1局ごとの記録（打てた手の並びを含む）を JSON で書き出す（--stage all なら、ステージごとに 出力.<ステージ>.json）。定石の集計（npm run balance:strategy）に渡せる
${outHelp('sim')}
${SET_HELP}`);
    return;
  }
  const games = Number(values.games), seed0 = Number(values.seed), jobs = Math.max(1, Number(values.jobs));
  if (!Number.isInteger(games) || games < 1 || !Number.isInteger(seed0)) throw new Error('--games と --seed は整数で指定してください');
  if (!['human', 'cpu'].includes(values.deck)) throw new Error('--deck は human か cpu です');
  const pair = values.levels ? values.levels.split(',') as CpuLevel[] : null;
  if (pair && (pair.length !== 2 || pair.some((x) => !SIM_LEVELS.includes(x)))) throw new Error(`--levels は ${SIM_LEVELS.join('・')} から2つをカンマでつなぎます`);
  const decks = values.decks ? parseDeckPair(values.decks) : null;
  if (decks && (pair || values.deck !== 'human')) throw new Error('--decks は --levels・--deck と一緒には使えません');
  const stages = values.stage === 'all' ? balanceStageIdsFor('duel') : [parseStage(values.stage)];
  if (stages.some((x) => !x)) throw new Error(`--stage は ${stageIdsFor('duel').join('・')}・all のどれかです`);
  const turnLimit = parseLimitArg(values['turn-limit']);
  if (turnLimit === undefined) throw new Error(`--turn-limit は ${TURN_LIMITS.join('・')}・none のどれかです`);
  const coreHp = parseCoreHp(values['core-hp']);
  if (values['core-hp'] !== undefined && coreHp === undefined) throw new Error(`--core-hp は ${CORE_HPS.join('・')} のどれかです`);
  const sets = parseSets(values.set), rules = withDeep(pair ?? [], []);
  const dir = sets.length || rules.length ? prepareDir(sets, rules) : null;
  try {
    const { E, cpu } = await importFrom(dir);
    const seeds = Array.from({ length: games }, (_, i) => seed0 + i);
    const rows: string[] = [], deckRows: string[] = [], full: string[] = [], extra: string[] = [];
    for (const stage of stages as StageId[]) {
      const board: Board = { stage, turnLimit, ...(coreHp === undefined ? {} : { coreHp }) };
      const results: SimRecord[] = [];
      const started = Date.now();
      const progress = () => {
        if (process.stderr.isTTY) process.stderr.write(`\r${stage}: ${results.length}/${games} 局`);
        else if (progressStep(results.length, games)) process.stderr.write(`${stage}: ${results.length}/${games} 局\n`);
      };
      const n = Math.min(jobs, games);
      await Promise.all(Array.from({ length: n }, (_, k) => new Promise<void>((resolve, reject) => {
        const w = new Worker(new URL(import.meta.url), { workerData: { dir, seeds: seeds.filter((_, i) => i % n === k), deck: values.deck, pair, decks, board } });
        w.on('message', (g: SimRecord) => { results.push(g); progress(); });
        w.on('error', reject);
        w.on('exit', (code) => (code ? reject(new Error(`子スレッドが ${code} で終わりました`)) : resolve()));
      })));
      process.stderr.write(`${process.stderr.isTTY ? '\n' : ''}${((Date.now() - started) / 1000).toFixed(1)} 秒\n`);
      results.sort((a, b) => a.seed! - b.seed!);
      const sum = summarize(E, results, turnLimit);
      const notes = [
        `コンピュータどうし（src/cpu.ts ${cpu.CPU_VERSION}）、山札: ${decks ? '見本（scripts/balance/decks.ts）' : values.deck === 'cpu' ? 'コンピュータの山札（両方の席）' : '人の山札（両方の席）'}`,
        `ステージ: ${STAGES[stage].name}（${stage}）、手番の上限: ${turnLimitName(turnLimit)}${turnLimit === null ? `（${MAX_TURNS}手番で打ち切り）` : ''}、コアサーバーの耐久: ${coreHp ?? E.BASE_HP}`,
        `種: ${seed0}〜${seed0 + games - 1}`,
        `数字の上書き: ${sets.length ? sets.map((x) => `${x.key}=${x.value}`).join(', ') : 'なし'}`,
      ];
      const versus = [...(pair ? [levelReport(results, pair)] : []), ...(decks ? [deckReport(results, decks)] : [])];
      extra.push(...versus.map((x) => `- ${STAGES[stage].name}: ${x}`));
      full.push(report(E, sum, { title: `コンピュータどうしの対戦（${STAGES[stage].name}）`, notes: [...notes, ...versus] }));
      if (values.json) writeFileSync(stages.length > 1 ? values.json.replace(/(\.json)?$/, `.${stage}.json`) : values.json, JSON.stringify({ notes, summary: sum, games: results }, null, 1));
      rows.push(stageRow(STAGES[stage].name, sum));
      if (decks) {
        const t = deckTally(results, decks);
        deckRows.push(`| ${STAGES[stage].name} | ${t.win} | ${t.lose} | ${t.draw} | ${t.rate.toFixed(1)}% |`);
      }
    }
    const brief = [
      `## ステージごとの先手・後手（コンピュータ ${cpu.CPU_VERSION}、手番の上限: ${turnLimitName(turnLimit)}、各 ${games} 局、種 ${seed0} から、数字の上書き: ${sets.length ? sets.map((x) => `${x.key}=${x.value}`).join(', ') : 'なし'}）`, '',
      '| ステージ | 先手の勝ち | 後手の勝ち | 引き分け | 先手の勝率（引き分けは半分） | 平均手番 | 上限まで行った |', '|---|---:|---:|---:|---:|---:|---:|', ...rows,
      ...(decks ? ['', `## ステージごとの ${SAMPLE_DECKS[decks[0]].name} 対 ${SAMPLE_DECKS[decks[1]].name}`, '', `| ステージ | ${SAMPLE_DECKS[decks[0]].name} の勝ち | 負け | 引き分け | 勝率（引き分けは半分） |`, '|---|---:|---:|---:|---:|', ...deckRows] : pair ? ['', ...extra] : []),
    ].join('\n');
    writeReport(values.out, [...full, brief].join('\n'));
    console.log([brief, '', `カード・ダメージ・決着の理由などの全部の表: ${values.out}（要る行だけを読む）`].join('\n'));
  } finally {
    removeDir(dir);
  }
}

function stageRow(name: string, s: ReturnType<typeof summarize>) {
  const { firstWins: f, secondWins: b, draws: d } = s.sides, n = s.games;
  const p = (x: number) => (100 * x / n).toFixed(1) + '%';
  return `| ${name} | ${f}（${p(f)}） | ${b}（${p(b)}） | ${d} | ${p(f + d / 2)} | ${s.turns.mean.toFixed(1)} | ${s.turnLimit.games}（${p(s.turnLimit.games)}） |`;
}

const QUICK_TURNS = [7, 10];

export function quickWins(games: SimRecord[], [a, b]: CpuLevel[]) {
  const share = (lv: CpuLevel) => QUICK_TURNS.map((t) => {
    const n = games.filter((g) => g.winner !== null && g.levels[g.winner] === lv && g.turns <= t).length;
    return `${t}手番以内 ${(100 * n / games.length).toFixed(1)}%`;
  }).join('・');
  return a === b ? share(a) : `${a} の勝ち ${share(a)} / ${b} の勝ち ${share(b)}`;
}

export function levelReport(games: SimRecord[], [a, b]: CpuLevel[]) {
  let win = 0, lose = 0, draw = 0;
  for (const g of games) {
    const sa = g.levels.indexOf(a);
    if (g.winner === null) draw++;
    else if (g.winner === sa) win++;
    else lose++;
  }
  const rate = ((win + draw / 2) / games.length * 100).toFixed(1);
  const time = (lv: CpuLevel) => {
    const t = games.flatMap((g) => g.think[g.levels.indexOf(lv)]).sort((x, y) => x - y);
    const q = (x: number) => t[Math.min(t.length - 1, Math.floor(t.length * x))].toFixed(1);
    return `${lv} 中央 ${q(0.5)}ms・99% ${q(0.99)}ms・最大 ${t[t.length - 1].toFixed(1)}ms`;
  };
  return `強さ: ${a} の ${win}勝 ${lose}敗 ${draw}分（${a} の勝率 ${rate}%）。早い決着: ${quickWins(games, [a, b])}。1手を選ぶ時間: ${time(a)}${a === b ? '' : ` / ${time(b)}`}`;
}

if (isMainThread && process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e: Error) => { console.error(e.message); process.exit(1); });
}
