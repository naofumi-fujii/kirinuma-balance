import { parseArgs } from 'node:util';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { parseSets, prepareDir, importFrom, removeDir, SET_HELP } from './patch.ts';
import type { CpuModule } from './patch.ts';
import type { EngineModule } from './stats.ts';
import { simGame } from './sim.ts';
import { SAMPLE_DECKS } from './decks.ts';
import { parseRules, RULE_HELP } from './rules.ts';
import { CYCLE } from './matchup.ts';
import { reportPath, writeReport, outHelp, progressStep } from './report.ts';
import type { CardId, GameOpts, Seat, StageId } from '../../src/engine.ts';

export const TARGETS = {
  card: { spread: 6.5 },
  deck: { min: 40, max: 60 },
  first: { min: 45, max: 55 },
  seatZ: 2.58,
  draw: { max: 1 },
  cycle: { above: 50 },
} as const;

export const GAMES = { mirror: 1000, draw: 400, card: 400, deck: 400, cycle: 400 } as const;
export const DRAW_TURN_LIMIT = 40;
export const METRICS = ['card', 'deck', 'first', 'seat', 'draw', 'cycle'] as const;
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
  if (metrics.includes('cycle')) {
    CYCLE.forEach((a, i) => {
      const b = CYCLE[(i + 1) % CYCLE.length];
      add(`cycle:${a}>${b}`, GAMES.cycle, (_, mark) => {
        const decks: (CardId[] | null)[] = [SAMPLE_DECKS[b].deck, SAMPLE_DECKS[b].deck];
        decks[mark] = SAMPLE_DECKS[a].deck;
        return { opts: { extraCards: base(), decks }, mark };
      });
    });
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

  if (metrics.includes('cycle')) {
    for (const c of marked('cycle:')) {
      const [a, b] = c.key.split('>');
      rows.push({ metric: 'cycle', name: `三すくみ: ${SAMPLE_DECKS[a].name} ＞ ${SAMPLE_DECKS[b].name}`, value: `${f1(c.mean)}%`, target: `${TARGETS.cycle.above}% より上`, ok: c.mean > TARGETS.cycle.above, detail: c.detail, stat: { value: c.mean, min: TARGETS.cycle.above, max: Infinity, games: c.games } });
    }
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

export interface Conditions { metrics: Metric[]; scale: number; seed: number; sets: string[]; rules: string[] }
export interface ShardFile {
  shard: number; shards: number; conditions: Conditions; versions: { cpu: string; rules: number }; total: number;
  secs: number; cpuSecs: number;
  games: [number, Seat | null, Seat][];
}

export function parseShard(s: string) {
  const [, a, b] = /^(\d+)\/(\d+)$/.exec(s) ?? [];
  const shard = Number(a), shards = Number(b);
  if (!(shard >= 1 && shard <= shards)) throw new Error(`--shard の形が違います: ${s}（例: 3/20 は、20台に分けた3台目）`);
  return { shard, shards };
}

export const shardIds = (total: number, shard: number, shards: number) => Array.from({ length: total }, (_, i) => i).filter((i) => i % shards === shard - 1);

export function mergeShards(files: ShardFile[], tasks: Task[]): Outcome[] {
  const same = (f: ShardFile) => JSON.stringify([f.shards, f.conditions, f.versions, f.total]);
  if (files.some((f) => same(f) !== same(files[0]))) throw new Error('条件（台数・指標・局数・種・上書き・版）の違う結果が混ざっています');
  if (files[0].total !== tasks.length) throw new Error(`対戦の一覧が打ったときと違います（打ったとき ${files[0].total} 局、今 ${tasks.length} 局）`);
  const outcomes = new Array<Outcome | undefined>(tasks.length).fill(undefined);
  for (const [i, winner, first] of files.flatMap((f) => f.games)) {
    if (!tasks[i] || outcomes[i]) throw new Error(`対戦 ${i} の結果が${tasks[i] ? '2つあります' : '一覧にありません'}`);
    outcomes[i] = { group: tasks[i].group, stage: tasks[i].stage, winner, first, mark: tasks[i].mark };
  }
  const missing = outcomes.filter((o) => !o).length;
  if (missing) throw new Error(`${missing} 局の結果が足りません（${files[0].shards} 台のうち、届いたのは ${files.map((f) => f.shard).sort((a, b) => a - b).join('・')} 台目）`);
  return outcomes as Outcome[];
}

function readShards(dir: string): ShardFile[] {
  const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
  if (!files.length) throw new Error(`${dir} に、台ごとの結果がありません`);
  return files.map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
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
      shard: { type: 'string' },
      merge: { type: 'boolean' },
      dir: { type: 'string', default: '.balance/shards' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(`使い方: npm run balance:check -- [--only card,deck,first,seat,draw,cycle] [--scale 1] [--seed 1] [--set KEY=数 ...] [--jobs N] [--json 出力.json] [--out 表.md] [--shard 3/20 | --merge]
  バランスの指標が目安（docs/balance.md）に入っているかを、コンピュータどうしの自動対戦で判定する。外れた指標があれば終了コード 1
  --only   測る指標だけ（${METRICS.join('・')}）。既定はすべて
  --scale  局数を何倍にするか（既定 1。0.25 などで早く粗く測れる。判定に使うのは 1 以上）
  --jobs   並列に打つスレッドの数（既定は CPU の数）
  --json   判定の行を JSON で書き出す
  --shard  何台かの計算機に分けて打つときの、この台の分だけを打つ（3/20 は、20台のうちの3台目）。判定はせず、1局ずつの結果を --dir に書く
  --merge  --dir にある全部の台の結果を集めて、分けずに打ったときと同じ表にする。指標・局数・種・上書きは、結果のファイルに書いてあるものを使う
  --dir    台ごとの結果を置くディレクトリ（既定 .balance/shards）
${outHelp('check')}
${RULE_HELP}
${SET_HELP}`);
    return;
  }
  const part = values.shard ? parseShard(values.shard) : null;
  if (part && values.merge) throw new Error('--shard と --merge は、一緒には使えません');
  const shards = values.merge ? readShards(values.dir) : null;
  const conditions: Conditions = shards?.[0].conditions ?? {
    metrics: (values.only ? values.only.split(',') : [...METRICS]) as Metric[],
    scale: Number(values.scale), seed: Number(values.seed), sets: values.set, rules: values.rule,
  };
  const { metrics, scale, seed: seed0 } = conditions, jobs = Math.max(1, Number(values.jobs));
  if (metrics.some((m) => !METRICS.includes(m))) throw new Error(`--only は ${METRICS.join('・')} をカンマでつなぎます`);
  if (!(scale > 0) || !Number.isInteger(seed0)) throw new Error('--scale は正の数、--seed は整数で指定してください');
  const sets = parseSets(conditions.sets);
  const rules = parseRules(conditions.rules);
  const dir = sets.length || rules.length ? prepareDir(sets, rules) : null;
  try {
    const { E, cpu } = await importFrom(dir);
    const versions = { cpu: cpu.CPU_VERSION, rules: E.RULE_VERSION };
    const tasks = planTasks(E, cpu, metrics, seed0, scale);
    let outcomes: Outcome[] = [], secs: number;
    if (shards) {
      if (JSON.stringify(shards[0].versions) !== JSON.stringify(versions)) throw new Error('台ごとの結果を打ったルールかコンピュータの版が、今のファイルと違います');
      outcomes = mergeShards(shards, tasks);
      secs = Math.max(...shards.map((s) => s.secs));
    } else {
      const ids = part ? shardIds(tasks.length, part.shard, part.shards) : tasks.map((_, i) => i);
      const games: ShardFile['games'] = [];
      const started = Date.now();
      await playTasks(dir, tasks, ids, jobs, (id, o) => {
        outcomes.push(o);
        games.push([id, o.winner, o.first]);
        if (process.stderr.isTTY) process.stderr.write(`\r${outcomes.length}/${ids.length} 局`);
        else if (progressStep(outcomes.length, ids.length)) process.stderr.write(`${outcomes.length}/${ids.length} 局\n`);
      });
      secs = (Date.now() - started) / 1000;
      process.stderr.write(`${process.stderr.isTTY ? '\n' : ''}${secs.toFixed(1)} 秒\n`);
      if (part) {
        const used = process.cpuUsage(), cpuSecs = (used.user + used.system) / 1e6;
        const file = join(values.dir, `${part.shard}-of-${part.shards}.json`);
        mkdirSync(values.dir, { recursive: true });
        writeFileSync(file, JSON.stringify({ ...part, conditions, versions, total: tasks.length, secs, cpuSecs, games: games.sort((a, b) => a[0] - b[0]) } satisfies ShardFile));
        console.log(`${part.shards} 台のうちの ${part.shard} 台目: ${games.length} 局、${secs.toFixed(0)} 秒、1局あたりの CPU の時間 ${((1000 * cpuSecs) / games.length).toFixed(0)} ミリ秒\n1局ずつの結果: ${file}`);
        return;
      }
    }
    const names = Object.fromEntries(Object.entries(E.CARDS).map(([id, c]) => [id, c.name]));
    const stages = E.balanceStageIdsFor('duel').map((id) => ({ id, name: E.STAGES[id].name }));
    const rows = judge(outcomes, metrics, names, stages);
    const notes = [
      `コンピュータどうし（src/cpu.ts ${cpu.CPU_VERSION}、両方ふつう）、ルールの版 ${E.RULE_VERSION}、コアサーバーの耐久 ${E.BASE_HP}、手番の上限 ${E.TURN_LIMIT}（引き分けの指標だけ ${DRAW_TURN_LIMIT}）`,
      `局数: ステージごとに 標準どうし ${Math.round(GAMES.mirror * scale)}・引き分け ${Math.round(GAMES.draw * scale)}・カード ${Math.round(GAMES.card * scale)}・見本 ${Math.round(GAMES.deck * scale)}・三すくみ ${Math.round(GAMES.cycle * scale)}（合わせて ${tasks.length} 局、${secs.toFixed(0)} 秒）。種は ${seed0} から`,
      `数字の上書き: ${sets.length ? sets.map((x) => `${x.key}=${x.value}`).join(', ') : 'なし'}`,
      `ルールの変更: ${rules.length ? rules.join('・') : 'なし'}`,
    ];
    if (shards) notes.push(`${shards.length} 台に分けて打った。秒はいちばん長くかかった台のもの。1局あたりの CPU の時間 ${((1000 * shards.reduce((a, s) => a + s.cpuSecs, 0)) / tasks.length).toFixed(0)} ミリ秒`);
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
