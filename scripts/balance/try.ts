import { parseArgs } from 'node:util';
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { parseSets, prepareDir, importFrom, removeDir, SET_HELP } from './patch.ts';
import type { SetOption, CpuModule } from './patch.ts';
import type { EngineModule } from './stats.ts';
import { simGame } from './sim.ts';
import { parseRules, RULE_HELP } from './rules.ts';
import { planTasks, judge, checkReport, METRICS, GAMES } from './check.ts';
import type { Task, Outcome, CheckRow, Metric } from './check.ts';
import { reportPath, writeReport, outHelp, progressStep } from './report.ts';
import { partOf, playSplit, SHARD_HELP, SHARD_OPTIONS, timeText } from './shard.ts';
import type { Split } from './shard.ts';

export interface Case { name: string; sets: SetOption[]; rules: string[] }

export const CHECKPOINTS = [0.25, 0.5] as const;
export const STOP_Z = 3;

export function parseCase(s: string): Case {
  const at = s.indexOf(':');
  if (at <= 0) throw new Error(`--case の形が違います: ${s}（例: "レベル上げCPU3:card.up.cost=3" や "そのまま:"）`);
  const name = s.slice(0, at).trim();
  const items = s.slice(at + 1).split(',').map((x) => x.trim()).filter(Boolean);
  const rules = items.filter((x) => x.startsWith('rule:')).map((x) => x.slice(5));
  return { name, sets: parseSets(items.filter((x) => !x.startsWith('rule:'))), rules: parseRules(rules) };
}

export function clearlyOut(rows: CheckRow[]): CheckRow[] {
  return rows.filter((r) => {
    if (!r.stat || !r.stat.games) return false;
    const { value, min, max, games } = r.stat;
    const off = value < min ? min - value : value > max ? value - max : 0;
    if (off <= 0) return false;
    const p = r.metric === 'draw' ? Math.max(max, 0.5) / 100 : 0.5;
    const sd = r.metric === 'draw' ? 100 * Math.sqrt((p * (1 - p)) / games) : 50 / Math.sqrt(games);
    return off > STOP_Z * sd;
  });
}

export function splitStages(tasks: Task[], seed0: number): Task[][] {
  const count = new Map<string, number>();
  const key = (t: Task) => `${t.group}|${t.stage}`;
  for (const t of tasks) count.set(key(t), (count.get(key(t)) ?? 0) + 1);
  const ends = [...CHECKPOINTS, 1];
  const stages: Task[][] = ends.map((): Task[] => []);
  for (const t of tasks) {
    const n = count.get(key(t))!, i = t.seed - seed0;
    stages[ends.findIndex((f) => i < Math.round(n * f))].push(t);
  }
  return stages;
}

export interface CaseResult { name: string; rows: CheckRow[]; stoppedAt: number | null; games: number; notes: string[] }

const caseItems = (c: Case) => [...c.sets.map((x) => `${x.key}=${x.value}`), ...c.rules.map((x) => `rule:${x}`)].join(', ') || 'なし（今のまま）';

export function trySummary(results: CaseResult[], path: string, notes: string[] = []) {
  const L = [`案の判定（${results.length} 案）:`, '', '| 案 | 判定 | 外れた指標（値・目安） |', '|---|---|---|'];
  for (const r of results) {
    const bad = r.stoppedAt === null ? r.rows.filter((x) => !x.ok) : clearlyOut(r.rows);
    const verdict = r.stoppedAt !== null ? `✗ 打ち切り（局数の ${r.stoppedAt} の時点）` : bad.length ? `✗ 外れ ${bad.length} 個` : '✓ すべて目安の中';
    L.push(`| ${r.name} | ${verdict} | ${bad.map((x) => `${x.name} ${x.value}（${x.target}）`).join(' / ')} |`);
  }
  for (const x of notes.filter((n) => n.includes('参考'))) L.push('', `- ${x}`);
  L.push('', `全体の表: ${path}（要る案・行だけを grep などで読む）`);
  return L.join('\n');
}

export function tryReport(results: CaseResult[], notes: string[]) {
  const L = ['# 案の判定（npm run balance:try）', '', ...notes.map((x) => `- ${x}`), ''];
  for (const r of results) {
    L.push(`# 案「${r.name}」`, '');
    if (r.stoppedAt !== null) L.push(`> 局数の ${r.stoppedAt} の時点（${r.games} 局）ではっきり外れた指標があり、打ち切った。下の値はその時点のもの`, '');
    L.push(checkReport(r.rows, r.notes));
  }
  return L.join('\n');
}

interface Job { c: number; t: Task }

if (!isMainThread && workerData?.tryJobs) {
  const { dirs, tryJobs } = workerData as { dirs: (string | null)[]; tryJobs: [number, Job][] };
  const mods = new Map<number, { E: EngineModule; cpu: CpuModule }>();
  for (const [i, { c, t }] of tryJobs) {
    if (!mods.has(c)) mods.set(c, await importFrom(dirs[c]));
    const { E, cpu } = mods.get(c)!;
    const level = cpu.DEFAULT_CPU_LEVEL;
    const g = simGame(E, cpu, t.seed, t.opts, [level, level]);
    parentPort!.postMessage({ i, o: { group: t.group, stage: t.stage, winner: g.winner, first: g.first, mark: t.mark } satisfies Outcome });
  }
}

async function runJobs(list: Job[], dirs: (string | null)[], jobs: number, done: (i: number, o: Outcome) => void) {
  const n = Math.min(jobs, list.length), numbered = list.map((x, i): [number, Job] => [i, x]);
  await Promise.all(Array.from({ length: n }, (_, k) => new Promise<void>((resolve, reject) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { dirs, tryJobs: numbered.filter(([i]) => i % n === k) } });
    w.on('message', ({ i, o }: { i: number; o: Outcome }) => done(i, o));
    w.on('error', reject);
    w.on('exit', (code) => (code ? reject(new Error(`子スレッドが ${code} で終わりました`)) : resolve()));
  })));
}

async function main() {
  const { values } = parseArgs({
    options: {
      case: { type: 'string', multiple: true, default: [] },
      only: { type: 'string' },
      scale: { type: 'string', default: '1' },
      seed: { type: 'string', short: 's', default: '1' },
      full: { type: 'boolean' },
      jobs: { type: 'string', short: 'j', default: String(availableParallelism()) },
      json: { type: 'string' },
      out: { type: 'string', default: reportPath('try') },
      ...SHARD_OPTIONS,
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help || !values.case.length) {
    console.log(`使い方: npm run balance:try -- --case "名前:KEY=数,KEY=数,rule:名前" [--case ...] [--only card,deck,first,seat,draw,type] [--scale 1] [--seed 1] [--full] [--jobs N] [--json 出力.json] [--out 表.md] [--shard 3/20 | --merge]
  バランス調整の案をいくつかまとめて、1回の実行で balance:check と同じ指標・目安で測る（docs/balance.md の「案をまとめて測る」）。
  画面には案ごとの合否と外れた指標だけを出す。どの案も目安に入らなければ終了コード 1
  --case   案（何度でも指定できる）。「名前:」の後に --set と同じ KEY=数 と、rule:<--rule の名前> をカンマでつなぐ。
           「そのまま:」のように項目を書かない案は、今のルールのまま測る
  --scale  局数を何倍にするか（既定 1）。--scale 1 で最後まで測った案の値は、同じ上書きの balance:check と同じになる
  --full   途中で打ち切らずに、すべての案を最後まで測る。既定は、局数の ${CHECKPOINTS.join('・')} の時点で、
           目安の端から偶然の幅（標準偏差）の ${STOP_Z} 倍より外れた指標がある案を打ち切る（南の席は見ない）
  --only・--seed・--jobs は balance:check と同じ
  --json   案ごとの判定の行を JSON で書き出す
${SHARD_HELP}
${outHelp('try')}
${RULE_HELP}
${SET_HELP}`);
    return;
  }
  const cases = values.case.map(parseCase);
  const metrics = (values.only ? values.only.split(',') : [...METRICS]) as Metric[];
  if (metrics.some((m) => !METRICS.includes(m))) throw new Error(`--only は ${METRICS.join('・')} をカンマでつなぎます`);
  const scale = Number(values.scale), seed0 = Number(values.seed), jobs = Math.max(1, Number(values.jobs));
  if (!(scale > 0) || !Number.isInteger(seed0)) throw new Error('--scale は正の数、--seed は整数で指定してください');
  const dirs = cases.map((c) => (c.sets.length || c.rules.length ? prepareDir(c.sets, c.rules) : null));
  try {
    const mods = await Promise.all(dirs.map((d) => importFrom(d)));
    const stagesOf = mods.map(({ E, cpu }) => splitStages(planTasks(E, cpu, metrics, seed0, scale), seed0));
    const outs: Outcome[][] = cases.map((): Outcome[] => []);
    const stoppedAt: (number | null)[] = cases.map((): number | null => null);
    const ends = values.full ? [1] : [...CHECKPOINTS, 1];
    const started = Date.now();
    const judgeCase = (c: number) => {
      const { E } = mods[c];
      return judge(outs[c], metrics, Object.fromEntries(Object.entries(E.CARDS).map(([id, x]) => [id, x.name])), E.balanceStageIdsFor('duel').map((id) => ({ id, name: E.STAGES[id].name })));
    };
    const jobsOf = (c: number, k: number) => (values.full ? stagesOf[c].flat() : stagesOf[c][k]).map((t): Job => ({ c, t }));
    const part = partOf(values), ready = new Map<Task, Outcome>();
    let split: Split<Outcome> | null = null;
    if (part) {
      const all = cases.flatMap((_, c) => stagesOf[c].flat().map((t): Job => ({ c, t })));
      split = await playSplit<Outcome>(part, [mods.map(({ E, cpu }) => [cpu.CPU_VERSION, E.RULE_VERSION]), cases], all, (ids, done) => runJobs(ids.map((i) => all[i]), dirs, jobs, (j, o) => done(ids[j], o)));
      if (!split) return;
      split.results.forEach((o, i) => ready.set(all[i].t, o));
    }
    for (let k = 0; k < ends.length; k++) {
      const live = cases.map((_, c) => c).filter((c) => stoppedAt[c] === null);
      const list = live.flatMap((c) => jobsOf(c, k)), label = `局数の ${ends[k]} まで（${live.length} 案）`;
      let done = 0;
      if (split) for (const { c, t } of list) outs[c].push(ready.get(t)!);
      else await runJobs(list, dirs, jobs, (i, o) => {
        outs[list[i].c].push(o);
        done++;
        if (process.stderr.isTTY) process.stderr.write(`\r${label}: ${done}/${list.length} 局${done === list.length ? '\n' : ''}`);
        else if (progressStep(done, list.length)) process.stderr.write(`${label}: ${done}/${list.length} 局\n`);
      });
      if (ends[k] === 1) break;
      for (const c of live) {
        const out = clearlyOut(judgeCase(c));
        if (!out.length) continue;
        stoppedAt[c] = ends[k];
        process.stderr.write(`案「${cases[c].name}」を打ち切り: ${out.map((r) => `${r.name} ${r.value}`).join(' / ')}\n`);
      }
    }
    const time = timeText(split, started);
    process.stderr.write(`${time}\n`);
    const results: CaseResult[] = cases.map((x, c) => ({
      name: x.name, rows: judgeCase(c), stoppedAt: stoppedAt[c], games: outs[c].length,
      notes: [`数字の上書きとルールの変更: ${caseItems(x)}`, `打った局数: ${outs[c].length}`],
    }));
    const { E, cpu } = mods[0];
    const notes = [
      `コンピュータどうし（src/cpu.ts ${cpu.CPU_VERSION}、両方ふつう）、ルールの版 ${E.RULE_VERSION}、コアサーバーの耐久 ${E.BASE_HP}（案で変えたものは除く）。指標: ${metrics.join('・')}`,
      `局数: balance:check の ${scale} 倍（ステージごとに 標準どうし ${Math.round(GAMES.mirror * scale)}・カード ${Math.round(GAMES.card * scale)} など）。種は ${seed0} から。${time}`,
      values.full ? '打ち切り: なし（--full）' : `打ち切り: 局数の ${CHECKPOINTS.join('・')} の時点で、目安の端から標準偏差の ${STOP_Z} 倍より外れた指標がある案`,
    ];
    if (scale < 1) notes.push(`局数を ${scale} 倍に減らしたので、判定は参考（目安の判定には --scale 1 を使う）`);
    console.log(trySummary(results, writeReport(values.out, tryReport(results, notes)), notes));
    if (values.json) writeFileSync(values.json, JSON.stringify({ notes, results }, null, 1));
    if (!results.some((r) => r.stoppedAt === null && r.rows.every((x) => x.ok))) process.exitCode = 1;
  } finally {
    dirs.forEach(removeDir);
  }
}

if (isMainThread && process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e: Error) => { console.error(e.message); process.exit(1); });
}
