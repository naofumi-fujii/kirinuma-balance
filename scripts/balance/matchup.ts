import { parseArgs } from 'node:util';
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { parseSets, prepareDir, importFrom, removeDir, SET_HELP } from './patch.ts';
import { parseRules, ruleOf, RULE_HELP } from './rules.ts';
import { simGame } from './sim.ts';
import type { SimRecord } from './sim.ts';
import type { EngineModule } from './stats.ts';
import { SAMPLE_DECKS, TYPES } from './decks.ts';
import { partOf, playSplit, SHARD_HELP, SHARD_OPTIONS, timeText } from './shard.ts';
import { runPool, servePool } from './side.ts';
import { reportPath, writeReport, outHelp } from './report.ts';
import type { CardId, Game, GameOpts, Seat, StageId } from '../../src/engine.ts';
import { CPU_LEVELS, DEFAULT_CPU_LEVEL, parseCpuLevel } from '../../src/cpu.ts';
import type { CpuLevel } from '../../src/cpu.ts';

export const TOP_TYPES = 6;
export const TYPE_GAMES = 200;

export interface Task { a: string; b: string; stage: StageId; seed: number; seats: string[] }
export interface Shape {
  bots: number;
  maxBots: number;
  maxLv: number;
  core: number;
  brute: { uses: number; cpu: number; finish: boolean };
}
export interface Outcome { a: string; b: string; stage: StageId; win: string | null; reason: string; turns: number; shape: Record<string, Shape> }

export function shapeOf(E: EngineModule, g: SimRecord): Shape[] {
  const S: Game = E.createGame(g.seed!, g.opts);
  const sum = [0, 0], turns = [0, 0], maxBots = [0, 0], maxLv = [1, 1], brute = [0, 1].map(() => ({ uses: 0, cpu: 0, finish: false }));
  const look = () => {
    for (const u of S.units) maxLv[u.owner] = Math.max(maxLv[u.owner], E.unitLv(u));
  };
  for (const m of g.moves) {
    const a = m.action, paid = a.type === 'play' && S.players[m.seat].hand.find((c) => c.uid === a.card)?.id === 'brute' ? E.cpuPaid(S, m.seat, 'brute', a.targets, a.cpu) : 0;
    if (!E.applyAction(S, m.seat, m.action).ok) throw new Error(`種 ${g.seed}: 記録の手が打てません`);
    if (paid) { const b = brute[m.seat]; b.uses++; b.cpu += paid; b.finish = !!S.result; }
    look();
    if (m.action.type !== 'end') continue;
    const n = S.units.filter((u) => u.owner === m.seat).length;
    sum[m.seat] += n; turns[m.seat]++;
    for (const s of [0, 1]) maxBots[s] = Math.max(maxBots[s], S.units.filter((u) => u.owner === s).length);
  }
  return [0, 1].map((s) => ({ bots: turns[s] ? sum[s] / turns[s] : 0, maxBots: maxBots[s], maxLv: maxLv[s], core: Math.max(0, E.baseOf(S, s).hp), brute: brute[s] }));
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

export interface TypePower { name: string; all: number; top: number | null; losesTo: string[]; worst: { name: string; rate: number } }

export function typePowers(names: readonly string[], rate: (a: string, b: string) => number): TypePower[] {
  const avg = (a: string, set: readonly string[]) => mean(set.filter((b) => b !== a).map((b) => rate(a, b)));
  const sorted = [...names].sort((a, b) => avg(b, names) - avg(a, names)), top = sorted.slice(0, TOP_TYPES);
  return sorted.map((name): TypePower => {
    const foes = names.filter((b) => b !== name).map((b) => ({ name: b, rate: rate(name, b) })).sort((x, y) => x.rate - y.rate);
    return { name, all: avg(name, names), top: top.includes(name) ? avg(name, top) : null, losesTo: foes.filter((f) => f.rate < 50).map((f) => f.name), worst: foes[0] };
  }).sort((a, b) => (b.top ?? -1) - (a.top ?? -1));
}
export const hardestToCounter = (powers: readonly TypePower[]) => powers.reduce((a, b) => (b.worst.rate > a.worst.rate ? b : a));

export function powersOf(outcomes: Outcome[], names: readonly string[], stages: readonly StageId[]): TypePower[] | null {
  const played = names.filter((x) => !SAMPLE_DECKS[x].misplayed);
  if (played.length < 3) return null;
  const rates = new Map(played.flatMap((a) => played.filter((b) => b !== a).map((b): [string, number] => [`${a},${b}`, pairRate(outcomes, a, b, stages).rate])));
  return typePowers(played, (a, b) => rates.get(`${a},${b}`)!);
}
const namesOf = (xs: readonly string[]) => xs.map((x) => SAMPLE_DECKS[x].name).join('・') || '無い';
function powerLines(powers: TypePower[]): string[] {
  const best = powers[0], h = hardestToCounter(powers), nm = (x: string) => SAMPLE_DECKS[x].name;
  return [
    `一番強い型: ${nm(best.name)}（上位${Math.min(TOP_TYPES, powers.length)}つの型どうしの平均 ${f1(best.top!)}%）。負け越す相手: ${namesOf(best.losesTo)}`,
    `ほかの型のすべてに勝ち越す型: ${h.worst.rate > 50 ? nm(h.name) : '無い'}（一番苦手な相手への勝率が一番高いのは ${nm(h.name)} で、${nm(h.worst.name)} に ${f1(h.worst.rate)}%）`,
  ];
}

export function matchupReport(outcomes: Outcome[], names: readonly string[], stages: { id: StageId; name: string }[], notes: string[]) {
  const ids = stages.map((s) => s.id);
  const nm = (x: string) => SAMPLE_DECKS[x].name;
  const L: string[] = ['## 型どうしの相性（npm run balance:matchup）', ''];
  for (const x of notes) L.push(`- ${x}`);
  const powers = powersOf(outcomes, names, ids);
  if (powers) {
    L.push('', '### 型の強さ（強い順）', '', ...powerLines(powers).map((x) => `- ${x}`));
    L.push(`- 上位${Math.min(TOP_TYPES, powers.length)}つは、全体の平均で選ぶ。コンピュータが使いこなせない見本は入れない`, '');
    L.push('| 型 | 上位どうしの平均の勝率 | 全体の平均の勝率 | 負け越す相手（苦手な順） | 一番苦手な相手への勝率 |', '|---|---:|---:|---|---:|');
    for (const p of powers) L.push(`| ${nm(p.name)} | ${p.top === null ? '-' : `${f1(p.top)}%`} | ${f1(p.all)}% | ${namesOf(p.losesTo)} | ${f1(p.worst.rate)}% |`);
  }
  L.push('', '### 行の見本の、列の見本に対する勝率（6ステージの平均）', '');
  L.push(`| | ${names.map(nm).join(' | ')} |`, `|---|${names.map(() => '---:').join('|')}|`);
  for (const a of names) L.push(`| ${nm(a)} | ${names.map((b) => (a === b ? '-' : `${f1(pairRate(outcomes, a, b, ids).rate)}%`)).join(' | ')} |`);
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
  const brutes: string[] = [];
  for (const a of names) {
    const mine = outcomes.filter((o) => o.a === a || o.b === a);
    const sh = mine.map((o) => o.shape[a]);
    const pc = (n: number) => `${f1((100 * n) / mine.length)}%`;
    const uses = sh.reduce((n, x) => n + x.brute.uses, 0), cpu = sh.reduce((n, x) => n + x.brute.cpu, 0);
    if (SAMPLE_DECKS[a].deck?.includes('brute')) brutes.push(`| ${nm(a)} | ${(uses / mine.length).toFixed(2)} | ${f1(cpu / uses)} | ${pc(sh.filter((x) => x.brute.finish).length)} | ${pc(mine.filter((o) => o.win === a).length)} |`);
    L.push(`| ${nm(a)} | ${f1(mean(sh.map((x) => x.bots)))} | ${f1(mean(sh.map((x) => x.maxBots)))} | ${[4, 5, 10].map((lv) => pc(sh.filter((x) => x.maxLv >= lv).length)).join(' | ')} | ${f1(mean(mine.map((o) => o.turns)))} | ${pc(mine.filter((o) => o.reason === 'base_destroyed').length)} | ${pc(mine.filter((o) => o.reason === 'turn_limit').length)} |`);
  }
  if (brutes.length) L.push('', '### 「総当たり攻撃」の使われ方（相手を問わず）', '', '| 見本 | 1局に使った回数 | 1回に払った CPU（平均） | 総当たり攻撃で決めた局 | 勝った局 |', '|---|---:|---:|---:|---:|', ...brutes);
  L.push('');
  return L.join('\n');
}

export function matchupSummary(outcomes: Outcome[], names: readonly string[], stageIds: StageId[], path: string) {
  const powers = powersOf(outcomes, names, stageIds);
  return [`型どうしの相性: ${outcomes.length} 局`, ...(powers ? powerLines(powers) : []), `全体の表: ${path}（要る行だけを grep などで読む）`].join('\n');
}

if (!isMainThread && workerData?.matchup) {
  const { dir, level } = workerData as { dir: string | null; level: CpuLevel };
  const { E, cpu } = await importFrom(dir);
  servePool((t: Task): Outcome => {
    const opts: GameOpts = { extraCards: t.seats.map((): CardId[] => [...cpu.LEVEL_CARDS[level]]), decks: t.seats.map((x) => SAMPLE_DECKS[x].deck), stage: t.stage };
    const g = simGame(E, cpu, t.seed, opts, [level, level]);
    const sh = shapeOf(E, g);
    return {
      a: t.a, b: t.b, stage: t.stage, win: g.winner === null ? null : t.seats[g.winner], reason: g.reason, turns: g.turns,
      shape: Object.fromEntries(t.seats.map((x, s: Seat) => [x, sh[s]])),
    };
  });
}

async function main() {
  const { values } = parseArgs({
    options: {
      decks: { type: 'string', default: TYPES.join(',') },
      games: { type: 'string', short: 'n', default: String(TYPE_GAMES) },
      seed: { type: 'string', short: 's', default: '1' },
      level: { type: 'string', default: DEFAULT_CPU_LEVEL },
      set: { type: 'string', multiple: true, default: [] },
      rule: { type: 'string', multiple: true, default: [] },
      jobs: { type: 'string', short: 'j', default: String(availableParallelism()) },
      json: { type: 'string' },
      out: { type: 'string', default: reportPath('matchup') },
      ...SHARD_OPTIONS,
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(`使い方: npm run balance:matchup -- [--decks swarm,elite,area] [--games ${TYPE_GAMES}] [--seed 1] [--level normal] [--rule 名前 ...] [--set KEY=数 ...] [--jobs N] [--json 出力.json] [--out 表.md] [--shard 3/20 | --merge]
  型の見本どうしを6ステージで戦わせ、一番強い型・その平均・負け越す相手と、行の見本の勝率を表にする（両方とも同じ強さのコンピュータ、席は1局ごとに入れ替える）
  --decks  見本の名前をカンマでつなぐ（${Object.keys(SAMPLE_DECKS).join('・')}）。既定は、コンピュータが使いこなせる型 ${TYPES.length} 個すべて（balance:check の型の指標と同じ対戦になる）。standard を足すと標準の山札との相性も出る
  --games  組・ステージごとの局数（既定 ${TYPE_GAMES}。見本が3つなら組も3つで、3×6×${TYPE_GAMES} = ${3 * 6 * TYPE_GAMES} 局）
  --level  両方のコンピュータの強さ（${CPU_LEVELS.join('・')}。既定 ${DEFAULT_CPU_LEVEL}）。専用カードも強さのとおりに足す
  --json   1局ごとの結果を JSON で書き出す
${SHARD_HELP}
${outHelp('matchup')}
${RULE_HELP}
${SET_HELP}`);
    return;
  }
  const names = values.decks.split(',');
  if (names.length < 2 || names.some((x) => !SAMPLE_DECKS[x]) || new Set(names).size !== names.length) throw new Error(`--decks は ${Object.keys(SAMPLE_DECKS).join('・')} から2つ以上を重ねずにカンマでつなぎます`);
  const level = parseCpuLevel(values.level);
  if (!level) throw new Error(`--level は ${CPU_LEVELS.join('・')} のどれかです`);
  const part = partOf(values), games = Number(values.games), seed0 = Number(values.seed), jobs = Math.max(1, Number(values.jobs));
  if (!Number.isInteger(games) || games < 1 || !Number.isInteger(seed0)) throw new Error('--games と --seed は整数で指定してください');
  const sets = parseSets(values.set), rules = parseRules(values.rule);
  const dir = sets.length || rules.length ? prepareDir(sets, rules) : null;
  try {
    const { E, cpu } = await importFrom(dir);
    const tasks = planTasks(E.balanceStageIdsFor('duel'), names, games, seed0);
    const started = Date.now();
    const split = await playSplit<Outcome>(part, [cpu.CPU_VERSION, E.RULE_VERSION, sets, rules, names.map((x) => SAMPLE_DECKS[x].deck), level], tasks, (ids, done) => runPool(new URL(import.meta.url), { matchup: true, dir, level }, ids.map((i) => tasks[i]), jobs, (k, o: Outcome) => done(ids[k], o)));
    if (!split) return;
    const outcomes = split.results;
    const notes = [
      `コンピュータどうし（src/cpu.ts ${cpu.CPU_VERSION}、両方${cpu.CPU_LEVEL_NAMES[level]}）、ルールの版 ${E.RULE_VERSION}、コアサーバーの耐久 ${E.BASE_HP}、手番の上限 ${E.TURN_LIMIT}`,
      `局数: 組・ステージごとに ${games}（合わせて ${tasks.length} 局、${timeText(split, started)}）。種は ${seed0} から。1つの組の勝率の標準偏差は ${f1(50 / Math.sqrt(games * E.balanceStageIdsFor('duel').length))} ポイント`,
      `ルールの変更: ${rules.length ? rules.map((x) => `${x}（${ruleOf(x)!.desc}）`).join('、') : 'なし'}`,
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
