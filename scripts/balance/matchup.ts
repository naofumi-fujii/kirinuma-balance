import { parseArgs } from 'node:util';
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { parseSets, prepareDir, importFrom, removeDir, SET_HELP } from './patch.ts';
import { parseRules, RULES, RULE_HELP } from './rules.ts';
import { simGame } from './sim.ts';
import type { SimRecord } from './sim.ts';
import type { EngineModule } from './stats.ts';
import { SAMPLE_DECKS } from './decks.ts';
import { reportPath, writeReport, outHelp, progressStep } from './report.ts';
import type { CardId, Game, GameOpts, Seat, StageId } from '../../src/engine.ts';

export const CYCLE = ['swarm', 'elite', 'area'] as const;

export interface Task { a: string; b: string; stage: StageId; seed: number; seats: string[] }
export interface Shape {
  bots: number;
  maxBots: number;
  maxLv: number;
  core: number;
}
export interface Outcome { a: string; b: string; stage: StageId; win: string | null; reason: string; turns: number; shape: Record<string, Shape> }

export function shapeOf(E: EngineModule, g: SimRecord): Shape[] {
  const S: Game = E.createGame(g.seed!, g.opts);
  const sum = [0, 0], turns = [0, 0], maxBots = [0, 0], maxLv = [1, 1];
  const look = () => {
    for (const u of S.units) maxLv[u.owner] = Math.max(maxLv[u.owner], E.unitLv(u));
  };
  for (const m of g.moves) {
    if (!E.applyAction(S, m.seat, m.action).ok) throw new Error(`種 ${g.seed}: 記録の手が打てません`);
    look();
    if (m.action.type !== 'end') continue;
    const n = S.units.filter((u) => u.owner === m.seat).length;
    sum[m.seat] += n; turns[m.seat]++;
    for (const s of [0, 1]) maxBots[s] = Math.max(maxBots[s], S.units.filter((u) => u.owner === s).length);
  }
  return [0, 1].map((s) => ({ bots: turns[s] ? sum[s] / turns[s] : 0, maxBots: maxBots[s], maxLv: maxLv[s], core: Math.max(0, E.baseOf(S, s).hp) }));
}

export function planTasks(stages: readonly StageId[], names: readonly string[], games: number, seed0: number): Task[] {
  const tasks: Task[] = [];
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      const a = names[i], b = names[j];
      for (const stage of stages) {
        for (let k = 0; k < games; k++) {
          const seed = seed0 + k;
          tasks.push({ a, b, stage, seed, seats: seed % 2 ? [a, b] : [b, a] });
        }
      }
    }
  }
  return tasks;
}

const rateOf = (games: Outcome[], a: string) => (100 * games.reduce((x, o) => x + (o.win === null ? 0.5 : o.win === a ? 1 : 0), 0)) / games.length;
const f1 = (x: number) => x.toFixed(1);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

export function pairRate(outcomes: Outcome[], a: string, b: string, stages: readonly StageId[]) {
  const games = outcomes.filter((o) => (o.a === a && o.b === b) || (o.a === b && o.b === a));
  const byStage = stages.map((s) => rateOf(games.filter((o) => o.stage === s), a));
  return { rate: mean(byStage), byStage, games: games.length };
}

export function cycleCheck(outcomes: Outcome[], cycle: readonly string[], stages: readonly StageId[], margin = 0) {
  const edges = cycle.map((a, i) => {
    const b = cycle[(i + 1) % cycle.length];
    const { rate } = pairRate(outcomes, a, b, stages);
    return { a, b, rate, ok: rate > 50 + margin };
  });
  return { edges, ok: edges.every((e) => e.ok) };
}

export function matchupReport(outcomes: Outcome[], names: readonly string[], stages: { id: StageId; name: string }[], notes: string[]) {
  const ids = stages.map((s) => s.id);
  const nm = (x: string) => SAMPLE_DECKS[x].name;
  const L: string[] = ['## 型どうしの相性（npm run balance:matchup）', ''];
  for (const x of notes) L.push(`- ${x}`);
  L.push('', '### 行の見本の、列の見本に対する勝率（6ステージの平均）', '');
  L.push(`| | ${names.map(nm).join(' | ')} |`, `|---|${names.map(() => '---:').join('|')}|`);
  for (const a of names) L.push(`| ${nm(a)} | ${names.map((b) => (a === b ? '-' : `${f1(pairRate(outcomes, a, b, ids).rate)}%`)).join(' | ')} |`);
  if (CYCLE.every((x) => names.includes(x))) {
    const c = cycleCheck(outcomes, CYCLE, ids);
    L.push('', `三すくみ（${CYCLE.map(nm).join(' ＞ ')} ＞ ${nm(CYCLE[0])}）: ${c.ok ? '成り立つ' : '成り立たない'}`, '');
    for (const e of c.edges) L.push(`- ${nm(e.a)} 対 ${nm(e.b)}: ${f1(e.rate)}% ${e.ok ? '✓' : '✗'}`);
  }
  L.push('', '### ステージごと（左の見本の勝率）', '');
  L.push(`| 組 | ${stages.map((s) => s.name).join(' | ')} |`, `|---|${stages.map(() => '---:').join('|')}|`);
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      const { byStage } = pairRate(outcomes, names[i], names[j], ids);
      L.push(`| ${nm(names[i])} 対 ${nm(names[j])} | ${byStage.map((x) => `${f1(x)}%`).join(' | ')} |`);
    }
  }
  L.push('', '### 型どおりに打てたか（見本ごと、相手を問わず）', '');
  L.push('| 見本 | 手番の終わりの bot の数（平均） | 1局で一番多かった bot の数（平均） | Lv4 以上に上げた局 | Lv5 以上に上げた局 | Lv10 まで上げた局 | 平均手番 | コアサーバーを落として決まった局 | 手番の上限まで行った局 |', '|---|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const a of names) {
    const mine = outcomes.filter((o) => o.a === a || o.b === a);
    const sh = mine.map((o) => o.shape[a]);
    const pc = (n: number) => `${f1((100 * n) / mine.length)}%`;
    L.push(`| ${nm(a)} | ${f1(mean(sh.map((x) => x.bots)))} | ${f1(mean(sh.map((x) => x.maxBots)))} | ${[4, 5, 10].map((lv) => pc(sh.filter((x) => x.maxLv >= lv).length)).join(' | ')} | ${f1(mean(mine.map((o) => o.turns)))} | ${pc(mine.filter((o) => o.reason === 'base_destroyed').length)} | ${pc(mine.filter((o) => o.reason === 'turn_limit').length)} |`);
  }
  L.push('');
  return L.join('\n');
}

export function matchupSummary(outcomes: Outcome[], names: readonly string[], stageIds: StageId[], path: string) {
  const nm = (x: string) => SAMPLE_DECKS[x].name;
  const L = [`型どうしの相性: ${outcomes.length} 局`];
  if (CYCLE.every((x) => names.includes(x))) {
    const c = cycleCheck(outcomes, CYCLE, stageIds);
    L[0] += `、三すくみは${c.ok ? '✓ 成り立つ' : '✗ 成り立たない'}`;
    L.push(c.edges.map((e) => `${nm(e.a)} 対 ${nm(e.b)} ${f1(e.rate)}% ${e.ok ? '✓' : '✗'}`).join(' / '));
  }
  L.push(`全体の表: ${path}（要る行だけを grep などで読む）`);
  return L.join('\n');
}

if (!isMainThread && workerData?.matchupTasks) {
  const { dir, matchupTasks } = workerData as { dir: string | null; matchupTasks: Task[] };
  const { E, cpu } = await importFrom(dir);
  const level = cpu.DEFAULT_CPU_LEVEL;
  for (const t of matchupTasks) {
    const opts: GameOpts = { extraCards: t.seats.map((): CardId[] => [...cpu.LEVEL_CARDS[level]]), decks: t.seats.map((x) => SAMPLE_DECKS[x].deck), stage: t.stage };
    const g = simGame(E, cpu, t.seed, opts, [level, level]);
    const sh = shapeOf(E, g);
    parentPort!.postMessage({
      a: t.a, b: t.b, stage: t.stage, win: g.winner === null ? null : t.seats[g.winner], reason: g.reason, turns: g.turns,
      shape: Object.fromEntries(t.seats.map((x, s: Seat) => [x, sh[s]])),
    } satisfies Outcome);
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      decks: { type: 'string', default: CYCLE.join(',') },
      games: { type: 'string', short: 'n', default: '400' },
      seed: { type: 'string', short: 's', default: '1' },
      set: { type: 'string', multiple: true, default: [] },
      rule: { type: 'string', multiple: true, default: [] },
      jobs: { type: 'string', short: 'j', default: String(availableParallelism()) },
      json: { type: 'string' },
      out: { type: 'string', default: reportPath('matchup') },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(`使い方: npm run balance:matchup -- [--decks ${CYCLE.join(',')}] [--games 400] [--seed 1] [--rule 名前 ...] [--set KEY=数 ...] [--jobs N] [--json 出力.json] [--out 表.md]
  型の見本どうしを6ステージで戦わせ、行の見本の勝率を表にする（両方ふつうのコンピュータ、席は1局ごとに入れ替える）
  --decks  見本の名前をカンマでつなぐ（${Object.keys(SAMPLE_DECKS).join('・')}）。既定は型の見本3つ。standard を足すと標準の山札との相性も出る
  --games  組・ステージごとの局数（既定 400。組が3つなら 3×6×400 = 7,200 局）
  --json   1局ごとの結果を JSON で書き出す
${outHelp('matchup')}
${RULE_HELP}
${SET_HELP}`);
    return;
  }
  const names = values.decks.split(',');
  if (names.length < 2 || names.some((x) => !SAMPLE_DECKS[x]) || new Set(names).size !== names.length) throw new Error(`--decks は ${Object.keys(SAMPLE_DECKS).join('・')} から2つ以上を重ねずにカンマでつなぎます`);
  const games = Number(values.games), seed0 = Number(values.seed), jobs = Math.max(1, Number(values.jobs));
  if (!Number.isInteger(games) || games < 1 || !Number.isInteger(seed0)) throw new Error('--games と --seed は整数で指定してください');
  const sets = parseSets(values.set), rules = parseRules(values.rule);
  const dir = sets.length || rules.length ? prepareDir(sets, rules) : null;
  try {
    const { E, cpu } = await importFrom(dir);
    const tasks = planTasks(E.balanceStageIdsFor('duel'), names, games, seed0);
    const outcomes: Outcome[] = [];
    const started = Date.now();
    const progress = () => {
      if (process.stderr.isTTY) process.stderr.write(`\r${outcomes.length}/${tasks.length} 局`);
      else if (progressStep(outcomes.length, tasks.length)) process.stderr.write(`${outcomes.length}/${tasks.length} 局\n`);
    };
    const n = Math.min(jobs, tasks.length);
    await Promise.all(Array.from({ length: n }, (_, k) => new Promise<void>((resolve, reject) => {
      const w = new Worker(new URL(import.meta.url), { workerData: { dir, matchupTasks: tasks.filter((_, i) => i % n === k) } });
      w.on('message', (o: Outcome) => { outcomes.push(o); progress(); });
      w.on('error', reject);
      w.on('exit', (code) => (code ? reject(new Error(`子スレッドが ${code} で終わりました`)) : resolve()));
    })));
    const secs = (Date.now() - started) / 1000;
    process.stderr.write(`${process.stderr.isTTY ? '\n' : ''}${secs.toFixed(1)} 秒\n`);
    const notes = [
      `コンピュータどうし（src/cpu.ts ${cpu.CPU_VERSION}、両方ふつう）、ルールの版 ${E.RULE_VERSION}、コアサーバーの耐久 ${E.BASE_HP}、手番の上限 ${E.TURN_LIMIT}`,
      `局数: 組・ステージごとに ${games}（合わせて ${tasks.length} 局、${secs.toFixed(0)} 秒）。種は ${seed0} から`,
      `ルールの変更: ${rules.length ? rules.map((x) => `${x}（${RULES[x].desc}）`).join('、') : 'なし'}`,
      `数字の上書き: ${sets.length ? sets.map((x) => `${x.key}=${x.value}`).join(', ') : 'なし'}`,
    ];
    const stages = E.balanceStageIdsFor('duel').map((id) => ({ id, name: E.STAGES[id].name }));
    const path = writeReport(values.out, matchupReport(outcomes, names, stages, notes));
    console.log(matchupSummary(outcomes, names, E.balanceStageIdsFor('duel'), path));
    if (values.json) writeFileSync(values.json, JSON.stringify({ notes, outcomes }, null, 1));
  } finally {
    removeDir(dir);
  }
}

if (isMainThread && process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e: Error) => { console.error(e.message); process.exit(1); });
}
