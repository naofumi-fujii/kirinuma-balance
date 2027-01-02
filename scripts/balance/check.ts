import { parseArgs } from 'node:util';
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { parseSets, prepareDir, importFrom, removeDir, SET_HELP } from './patch.ts';
import type { CpuModule } from './patch.ts';
import type { EngineModule } from './stats.ts';
import { simGame } from './sim.ts';
import { SAMPLE_DECKS, TYPES } from './decks.ts';
import { parseRules, RULE_HELP } from './rules.ts';
import { TOP_TYPES, TYPE_GAMES, hardestToCounter, typePowers } from './matchup.ts';
import { reportPath, writeReport, outHelp } from './report.ts';
import { partOf, playSplit, SHARD_HELP, SHARD_OPTIONS } from './shard.ts';
import type { CardId, GameOpts, Seat, StageId } from '../../src/engine.ts';

export const TARGETS = {
  card: { spread: 6.5 },
  deck: { min: 40, max: 60 },
  first: { min: 45, max: 55 },
  seatZ: 2.58,
  draw: { max: 1 },
  type: { top: 60, counter: 50 },
} as const;

export const GAMES = { mirror: 1000, draw: 400, card: 400, deck: 400, type: TYPE_GAMES } as const;
export const DRAW_TURN_LIMIT = 40;
export const METRICS = ['card', 'deck', 'first', 'seat', 'draw', 'type'] as const;
export type Metric = (typeof METRICS)[number];

export interface Task { group: string; stage: StageId; seed: number; opts: GameOpts; mark: Seat | null }
export interface Outcome { group: string; stage: StageId; winner: Seat | null; first: Seat; mark: Seat | null }

export function swapSlots(deck: readonly CardId[]): number[] {
  return deck.map((_, i) => i);
}

export function swapCard(deck: readonly CardId[], slot: number, id: CardId): CardId[] {
  return deck.map((c, i) => (i === slot ? id : c));
}

export function planTasks(E: EngineModule, cpu: CpuModule, metrics: readonly Metric[], seed0: number, scale = 1): Task[] {
  const tasks: Task[] = [];
  const level = cpu.DEFAULT_CPU_LEVEL;
  const base = () => [[...cpu.LEVEL_CARDS[level]], [...cpu.LEVEL_CARDS[level]]] as CardId[][];
  const add = (group: string, games: number, make: (seed: number, mark: Seat, i: number) => { opts: GameOpts; mark: Seat | null }) => {
    for (const stage of E.balanceStageIdsFor('duel')) {
      for (let i = 0; i < Math.round(games * scale); i++) {
        const seed = seed0 + i;
        const { opts, mark } = make(seed, seed % 2 ? 0 : 1, i);
        tasks.push({ group, stage, seed, opts: { ...opts, stage }, mark });
      }
    }
  };
  if (metrics.includes('first') || metrics.includes('seat')) add('mirror', GAMES.mirror, () => ({ opts: { extraCards: base() }, mark: null }));
  if (metrics.includes('draw')) add('draw', GAMES.draw, () => ({ opts: { extraCards: base(), turnLimit: DRAW_TURN_LIMIT }, mark: null }));
  if (metrics.includes('card')) {
    const slots = swapSlots(E.DECK);
    for (const id of E.DECK_CHOICES.filter((x) => !(E.isSingle(x) && E.DECK.includes(x)))) {
      add(`card:${id}`, GAMES.card, (_, mark, i) => {
        const decks: (CardId[] | null)[] = [null, null];
        decks[mark] = swapCard(E.DECK, slots[Math.floor(i / 2) % slots.length], id);
        return { opts: { extraCards: base(), decks }, mark };
      });
    }
  }
  if (metrics.includes('deck')) {
    for (const [name, d] of Object.entries(SAMPLE_DECKS)) {
      if (!d.deck || d.archetype || d.combo) continue;
      add(`deck:${name}`, GAMES.deck, (_, mark) => {
        const decks: (CardId[] | null)[] = [null, null];
        decks[mark] = d.deck;
        return { opts: { extraCards: base(), decks }, mark };
      });
    }
  }
  if (metrics.includes('type')) {
    TYPES.forEach((a, i) => TYPES.slice(i + 1).forEach((b) => {
      add(`type:${a}>${b}`, GAMES.type, (_, mark) => {
        const decks: (CardId[] | null)[] = [SAMPLE_DECKS[b].deck, SAMPLE_DECKS[b].deck];
        decks[mark] = SAMPLE_DECKS[a].deck;
        return { opts: { extraCards: base(), decks }, mark };
      });
    }));
  }
  return tasks;
}

const score = (o: Pick<Outcome, 'winner'>, seat: Seat) => (o.winner === null ? 0.5 : o.winner === seat ? 1 : 0);
const pct = (xs: number[]) => (xs.length ? (100 * xs.reduce((a, b) => a + b, 0)) / xs.length : NaN);
const f1 = (x: number) => x.toFixed(1);

export interface RowStat { value: number; min: number; max: number; games: number }
export interface CheckRow { metric: Metric; name: string; value: string; target: string; ok: boolean; detail: string; stat?: RowStat }

export function judge(outcomes: Outcome[], metrics: readonly Metric[], names: Record<string, string>, stages: { id: StageId; name: string }[]): CheckRow[] {
  const rows: CheckRow[] = [];
  const byGroup = new Map<string, Outcome[]>();
  for (const o of outcomes) {
    if (!byGroup.has(o.group)) byGroup.set(o.group, []);
    byGroup.get(o.group)!.push(o);
  }
  const perStage = (games: Outcome[], f: (o: Outcome) => number) => stages.map((s) => ({ stage: s, rate: pct(games.filter((o) => o.stage === s.id).map(f)) }));
  const stageDetail = (xs: { stage: { name: string }; rate: number }[]) => xs.map((x) => `${x.stage.name} ${f1(x.rate)}`).join(' / ');
  const range = (t: { min: number; max: number }) => `${t.min}〜${t.max}%`;
  const inRange = (x: number, t: { min: number; max: number }) => x >= t.min && x <= t.max;

  const marked = (prefix: string) => [...byGroup].filter(([group]) => group.startsWith(prefix)).map(([group, games]) => {
    const xs = perStage(games, (o) => score(o, o.mark!));
    return { key: group.slice(prefix.length), mean: xs.reduce((a, x) => a + x.rate, 0) / xs.length, detail: stageDetail(xs), games: games.length };
  });
  if (metrics.includes('card')) {
    const cards = marked('card:');
    const avg = cards.reduce((a, c) => a + c.mean, 0) / cards.length;
    const t = { min: avg - TARGETS.card.spread, max: avg + TARGETS.card.spread };
    for (const c of cards) {
      rows.push({ metric: 'card', name: `「${names[c.key] ?? c.key}」と1枚入れ替えた側`, value: `${f1(c.mean)}%`, target: `平均 ${f1(avg)} ± ${TARGETS.card.spread}（${f1(t.min)}〜${f1(t.max)}%）`, ok: inRange(c.mean, t), detail: c.detail, stat: { value: c.mean, ...t, games: c.games } });
    }
  }
  if (metrics.includes('deck')) {
    for (const d of marked('deck:')) {
      rows.push({ metric: 'deck', name: `見本「${SAMPLE_DECKS[d.key]?.name ?? d.key}」`, value: `${f1(d.mean)}%`, target: range(TARGETS.deck), ok: inRange(d.mean, TARGETS.deck), detail: d.detail, stat: { value: d.mean, ...TARGETS.deck, games: d.games } });
    }
  }

  if (metrics.includes('type') && marked('type:').length) {
    const rates = new Map<string, number>(), nm = (x: string) => SAMPLE_DECKS[x].name;
    let pairGames = Infinity;
    for (const p of marked('type:')) {
      const [a, b] = p.key.split('>');
      rates.set(p.key, p.mean).set(`${b}>${a}`, 100 - p.mean);
      pairGames = Math.min(pairGames, p.games);
    }
    const powers = typePowers([...new Set([...rates.keys()].map((k) => k.split('>')[0]))], (a, b) => rates.get(`${a}>${b}`)!);
    const best = powers[0], top = powers.filter((p) => p.top !== null), h = hardestToCounter(powers);
    rows.push({ metric: 'type', name: `一番強い型（上位${TOP_TYPES}つの型どうしの平均の勝率）`, value: `${nm(best.name)} ${f1(best.top!)}%`, target: `${TARGETS.type.top}% 以下`, ok: best.top! <= TARGETS.type.top, detail: top.map((p) => `${nm(p.name)} ${f1(p.top!)}`).join(' / '), stat: { value: best.top!, min: -Infinity, max: TARGETS.type.top, games: pairGames * (top.length - 1) } });
    const ok = h.worst.rate <= TARGETS.type.counter;
    rows.push({ metric: 'type', name: 'ほかの型のすべてに勝ち越す型', value: ok ? '無い' : nm(h.name), target: '無い', ok, detail: `一番苦手な相手への勝率が一番高いのは ${nm(h.name)} で、${nm(h.worst.name)} に ${f1(h.worst.rate)}%`, stat: { value: h.worst.rate, min: -Infinity, max: TARGETS.type.counter, games: pairGames } });
  }

  const mirror = byGroup.get('mirror') ?? [];
  if (metrics.includes('first')) {
    for (const x of perStage(mirror, (o) => score(o, o.first))) {
      const n = mirror.filter((o) => o.stage === x.stage.id).length;
      rows.push({ metric: 'first', name: `先手（${x.stage.name}）`, value: `${f1(x.rate)}%`, target: range(TARGETS.first), ok: inRange(x.rate, TARGETS.first), detail: `${n}局`, stat: { value: x.rate, ...TARGETS.first, games: n } });
    }
  }
  if (metrics.includes('seat')) {
    const n = mirror.length;
    const rate = pct(mirror.map((o) => score(o, 0)));
    const sd = 50 / Math.sqrt(n);
    const z = (rate - 50) / sd;
    rows.push({ metric: 'seat', name: '南の席（席 0）', value: `${f1(rate)}%`, target: `50 ± ${f1(TARGETS.seatZ * sd)}%`, ok: Math.abs(z) <= TARGETS.seatZ, detail: `${n}局、ずれは標準偏差の ${Math.abs(z).toFixed(2)} 倍` });
  }
  if (metrics.includes('draw')) {
    const games = byGroup.get('draw') ?? [];
    const draws = games.filter((o) => o.winner === null).length;
    const rate = pct(games.map((o) => (o.winner === null ? 1 : 0)));
    rows.push({ metric: 'draw', name: `引き分け（手番の上限 ${DRAW_TURN_LIMIT}）`, value: `${f1(rate)}%`, target: `${TARGETS.draw.max}% 以下`, ok: rate <= TARGETS.draw.max, detail: `${games.length}局のうち ${draws}局`, stat: { value: rate, min: -Infinity, max: TARGETS.draw.max, games: games.length } });
  }
  return rows;
}

export function checkReport(rows: CheckRow[], notes: string[] = []) {
  const bad = rows.filter((r) => !r.ok);
  const L = ['## バランスの判定（npm run balance:check）', ''];
  for (const x of notes) L.push(`- ${x}`);
  L.push(`- 結果: ${bad.length ? `目安から外れた指標が ${bad.length} 個` : 'すべて目安の中'}`, '');
  L.push('| 判定 | 指標 | 値 | 目安 | 内訳 |', '|---|---|---:|---|---|');
  for (const r of [...bad, ...rows.filter((r) => r.ok)]) L.push(`| ${r.ok ? '✓' : '✗ 外れ'} | ${r.name} | ${r.value} | ${r.target} | ${r.detail} |`);
  L.push('');
  return L.join('\n');
}

export function checkSummary(rows: CheckRow[], path: string, notes: string[] = []) {
  const bad = rows.filter((r) => !r.ok);
  const L = [`バランスの判定: ${bad.length ? `✗ 目安から外れた指標が ${bad.length} 個` : '✓ すべて目安の中'}（${rows.length} 行）`];
  for (const r of bad) L.push(`- ✗ ${r.name}: ${r.value}（目安 ${r.target}）内訳 ${r.detail}`);
  for (const x of notes.filter((n) => n.includes('参考'))) L.push(`- ${x}`);
  L.push(`全体の表: ${path}（要る行だけを grep などで読む）`);
  return L.join('\n');
}

async function playTasks(dir: string | null, tasks: Task[], ids: number[], jobs: number, done: (id: number, o: Outcome) => void) {
  const n = Math.min(jobs, ids.length);
  await Promise.all(Array.from({ length: n }, (_, k) => new Promise<void>((resolve, reject) => {
    const mine = ids.filter((_, i) => i % n === k);
    const w = new Worker(new URL(import.meta.url), { workerData: { dir, checkTasks: mine.map((i) => tasks[i]) } });
    let next = 0;
    w.on('message', (o: Outcome) => done(mine[next++], o));
    w.on('error', reject);
    w.on('exit', (code) => (code ? reject(new Error(`子スレッドが ${code} で終わりました`)) : resolve()));
  })));
}

if (!isMainThread && workerData?.checkTasks) {
  const { dir, checkTasks } = workerData as { dir: string | null; checkTasks: Task[] };
  const { E, cpu } = await importFrom(dir);
  const level = cpu.DEFAULT_CPU_LEVEL;
  for (const t of checkTasks) {
    const g = simGame(E, cpu, t.seed, t.opts, [level, level]);
    parentPort!.postMessage({ group: t.group, stage: t.stage, winner: g.winner, first: g.first, mark: t.mark } satisfies Outcome);
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      only: { type: 'string' },
      scale: { type: 'string', default: '1' },
      seed: { type: 'string', short: 's', default: '1' },
      set: { type: 'string', multiple: true, default: [] },
      rule: { type: 'string', multiple: true, default: [] },
      jobs: { type: 'string', short: 'j', default: String(availableParallelism()) },
      json: { type: 'string' },
      out: { type: 'string', default: reportPath('check') },
      ...SHARD_OPTIONS,
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(`使い方: npm run balance:check -- [--only card,deck,first,seat,draw,type] [--scale 1] [--seed 1] [--set KEY=数 ...] [--jobs N] [--json 出力.json] [--out 表.md] [--shard 3/20 | --merge]
  バランスの指標が目安（docs/balance.md）に入っているかを、コンピュータどうしの自動対戦で判定する。外れた指標があれば終了コード 1
  --only   測る指標だけ（${METRICS.join('・')}）。既定はすべて
  --scale  局数を何倍にするか（既定 1。0.25 などで早く粗く測れる。判定に使うのは 1 以上）
  --jobs   並列に打つスレッドの数（既定は CPU の数）
  --json   判定の行を JSON で書き出す
${SHARD_HELP}
${outHelp('check')}
${RULE_HELP}
${SET_HELP}`);
    return;
  }
  const part = partOf(values), metrics = (values.only ? values.only.split(',') : [...METRICS]) as Metric[];
  const scale = Number(values.scale), seed0 = Number(values.seed), jobs = Math.max(1, Number(values.jobs));
  if (metrics.some((m) => !METRICS.includes(m))) throw new Error(`--only は ${METRICS.join('・')} をカンマでつなぎます`);
  if (!(scale > 0) || !Number.isInteger(seed0)) throw new Error('--scale は正の数、--seed は整数で指定してください');
  const sets = parseSets(values.set);
  const rules = parseRules(values.rule);
  const dir = sets.length || rules.length ? prepareDir(sets, rules) : null;
  try {
    const { E, cpu } = await importFrom(dir);
    const tasks = planTasks(E, cpu, metrics, seed0, scale);
    const split = await playSplit<Outcome>(part, [cpu.CPU_VERSION, E.RULE_VERSION, sets, rules], tasks, (ids, done) => playTasks(dir, tasks, ids, jobs, done));
    if (!split) return;
    const { results: outcomes, secs, machines } = split;
    if (!machines) process.stderr.write(`${secs.toFixed(1)} 秒\n`);
    const names = Object.fromEntries(Object.entries(E.CARDS).map(([id, c]) => [id, c.name]));
    const stages = E.balanceStageIdsFor('duel').map((id) => ({ id, name: E.STAGES[id].name }));
    const rows = judge(outcomes, metrics, names, stages);
    const notes = [
      `コンピュータどうし（src/cpu.ts ${cpu.CPU_VERSION}、両方ふつう）、ルールの版 ${E.RULE_VERSION}、コアサーバーの耐久 ${E.BASE_HP}、手番の上限 ${E.TURN_LIMIT}（引き分けの指標だけ ${DRAW_TURN_LIMIT}）`,
      `局数: ステージごとに 標準どうし ${Math.round(GAMES.mirror * scale)}・引き分け ${Math.round(GAMES.draw * scale)}・カード ${Math.round(GAMES.card * scale)}・見本 ${Math.round(GAMES.deck * scale)}・型の組 ${Math.round(GAMES.type * scale)}（合わせて ${tasks.length} 局、${secs.toFixed(0)} 秒）。種は ${seed0} から`,
      `数字の上書き: ${sets.length ? sets.map((x) => `${x.key}=${x.value}`).join(', ') : 'なし'}`,
      `ルールの変更: ${rules.length ? rules.join('・') : 'なし'}`,
    ];
    if (machines) notes.push(`${machines.count} 台に分けて打った。秒はいちばん長くかかった台のもの。1局あたりの CPU の時間 ${((1000 * machines.cpuSecs) / tasks.length).toFixed(0)} ミリ秒`);
    if (scale < 1) notes.push(`局数を ${scale} 倍に減らしたので、判定は参考（目安の判定には --scale 1 以上を使う）`);
    console.log(checkSummary(rows, writeReport(values.out, checkReport(rows, notes)), notes));
    if (values.json) writeFileSync(values.json, JSON.stringify({ notes, rows }, null, 1));
    if (rows.some((r) => !r.ok)) process.exitCode = 1;
  } finally {
    removeDir(dir);
  }
}

if (isMainThread && process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e: Error) => { console.error(e.message); process.exit(1); });
}
