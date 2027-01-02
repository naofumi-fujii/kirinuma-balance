import { parseArgs } from 'node:util';
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import type { CardId, Seat } from '../../src/engine.ts';
import { DEFAULT_CPU_LEVEL } from '../../src/cpu.ts';
import type { CpuLevel } from '../../src/cpu.ts';
import { DEEP, parseLevels, SIM_LEVELS, SIM_LEVEL_NAMES, SIM_LEVEL_SHORT, withDeep } from './level.ts';
import { parseSets, prepareDir, importFrom, removeDir, SET_HELP } from './patch.ts';
import { bombTable, pitTable, pressTable, ransomTable, stallTable, swapTable, throttleTable } from './play-counts.ts';
import { addedOf, drops, HOOKS_RULE, isEven, NEAR, parseRow, playDecks, playStyles, STYLES } from './play-styles.ts';
import type { HookedCpu, PlayGame, PlaySide, PlayTask, UseLog } from './play-styles.ts';
import { reportPath, writeReport, outHelp, progressStep } from './report.ts';
import { parseRules, RULE_HELP } from './rules.ts';
import { BLANK, groupNotes, MARK, MARK_Z, meanSd, MIN_SEEDS, sceneColumn, sceneTable } from './scenes.ts';
import type { ColumnGroup } from './scenes.ts';
import { runPool, servePool } from './side.ts';
import { parseStages } from './sim.ts';
import type { EngineModule } from './stats.ts';
import { mean, num, pct } from './turn.ts';

const ANY = 'X:X@cant,X@must:X@cant,X@read:X@cant,X:X';
const BOMB = 'X:plain,X@read:plain,X@core:plain,X:plain@blind,plain:plain,X:X';
const PRESETS: Partial<Record<CardId, string>> = {
  throttle: 'X:X@cant,X@read:X@cant,X:X@blind,X@cant:X@cant,X:X,X@read:X@read',
  tarpit: 'X:plain,X@read:plain,X:plain@blind,throttle:plain,X+throttle:plain,plain:plain,X:X,X+throttle:X+throttle',
  timebomb: BOMB,
  hexbomb: BOMB,
  bluescreen: 'X:X@cant,X:X@cant@far,X@lv5:X@cant,X@lv5:X@cant@far',
  ransomware: 'X:X@cant,X@must:X@cant,X@read:X@cant,X:X,plain:plain',
  ping: 'X:X@cant,X@must:X@cant,X@read:X@cant,X:X,X+X:X+X@cant,X+X:X+X,plain:plain',
  forkbomb: 'X:X@cant,X@low1:X@cant,X@foes3:X@cant,X@read:X@cant,X+X:X+X@cant',
};
export const rowsFor = (card: string): string[] => (PRESETS[card as CardId] ?? ANY).replaceAll('X', card).split(',');

interface Job { dir: string; t: PlayTask }
if (!isMainThread && workerData?.playGames) {
  const mods = new Map<string, Promise<{ E: EngineModule; cpu: HookedCpu }>>();
  servePool(async ({ dir, t }: Job) => {
    if (!mods.has(dir)) mods.set(dir, importFrom(dir) as Promise<{ E: EngineModule; cpu: HookedCpu }>);
    const { E, cpu } = await mods.get(dir)!;
    return playStyles(E, cpu, t);
  });
}

interface Run { name: string; sides: [PlaySide, PlaySide]; level: CpuLevel; blank: boolean }
export function scoreGap(a: PlayGame[], b: PlayGame[], games: number): string {
  const bySeed = Array.from({ length: games }, (_, i) => a.flatMap((g, k) => (k % games === i ? [100 * (b[k].score - g.score)] : []))), { mean: m, sd } = meanSd(bySeed);
  return `${m! >= 0 ? '+' : ''}${m!.toFixed(1)}${sd === null ? '' : ` ± ${sd.toFixed(1)}`}${sd !== null && games >= MIN_SEEDS && Math.abs(m!) > MARK_Z * sd ? ` ${MARK}` : ''}`;
}
export function useRow(name: string, { cards }: PlaySide, games: PlayGame[], k: 0 | 1): string[] {
  if (!cards.length) return [];
  const logs = games.map((g) => g.seats[k]), uses = logs.flatMap((x) => x.uses), sum = (f: (x: PlayGame['seats'][0]) => number) => logs.reduce((n, x) => n + f(x), 0), avg = (f: (u: UseLog) => number) => num(mean(uses.map(f)));
  const kinds = [...new Set(cards)], times = kinds.map((id) => `${kinds.length > 1 ? `${id} ` : ''}${num(uses.filter((u) => u.id === id).length / games.length)}`).join('・');
  return [`| ${name} | ${k ? '相手' : '測る側'} | ${num(sum((x) => x.drawn) / games.length)} | ${times} | ${pct(uses.length / sum((x) => x.drawn))} | ${avg((u) => u.foe)} | ${avg((u) => u.mine)} | ${avg((u) => u.cpu)} | ${avg((u) => u.hit)} | ${avg((u) => u.down)} | ${avg((u) => u.lost)} | ${pct(sum((x) => x.near) / sum((x) => x.held))} |`];
}

async function main() {
  const { values } = parseArgs({
    options: {
      card: { type: 'string' },
      rows: { type: 'string' },
      level: { type: 'string', default: DEFAULT_CPU_LEVEL },
      rule: { type: 'string', multiple: true, default: [] },
      set: { type: 'string', multiple: true, default: [] },
      stage: { type: 'string', default: 'all' },
      games: { type: 'string', short: 'g', default: '100' },
      seed: { type: 'string', short: 's', default: '1' },
      jobs: { type: 'string', short: 'j', default: String(Math.max(1, availableParallelism() - 1)) },
      json: { type: 'string' },
      out: { type: 'string', default: reportPath('plays') },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(`使い方: npm run balance:plays -- --card bluescreen [--level normal,deep] [--set KEY=数 ...] [--stage all|standard,...] [--games 100] [--seed 1] [--jobs N] [--json 値.json] [--out 表.md]
         npm run balance:plays -- --rows bluescreen:bluescreen@cant,bluescreen@lv5:bluescreen@cant@far
  カードの使い方と、相手のカードへの守り方だけを席ごとに変えて対戦させ、強さと使われ方を比べる（issue #700）。測る側の席は1局ごとに入れ替える
  --card   測るカード。決まった組（scripts/balance/plays.ts の PRESETS。無いカードは ${ANY}）を、X をこのカードにして打つ
  --rows   比べる組「測る側:相手」をカンマでつなぐ。片方の席は、カードの名前（+ で重ねる。標準の山札の1枚ずつと替える。標準の山札にあるカードは、そのまま）か plain（標準の山札のまま）に、打ち方を @ でつなぐ（いくつでも）
${Object.entries(STYLES).map(([k, x]) => `           ${x.foe ? '守り方' : '使い方'} @${`${k}${x.n || ''}`.padEnd(6)} ${x.desc.replace('{n}', x.n === undefined ? '' : 'N')}`).join('\n')}
           名前の後ろの数 N は変えられる（@lv5・@far3・@read6 など）。@cant・@must・@read・@core は、1つの席に1つだけ。新しい打ち方は、scripts/balance/play-styles.ts の STYLES に1行足す
           両方の席が同じ組は、場面（balance:scenes と同じ行。同じ枠を「空のカード」に替えた対戦との差）も数える
  --level  両方の席のコンピュータの強さ（${SIM_LEVELS.join('・')}）。2つ書くと、両方で測って並べる。${DEEP} は計測だけに使う、より深く読むもの
  --games  組ごとの、ステージごとの局数
  --json   場面の値を書き出す（balance:scenes の --json と同じ形）
${outHelp('plays')}
${RULE_HELP}
${SET_HELP}`);
    return;
  }
  if (!values.card === !values.rows) throw new Error('--card か --rows の、どちらか1つを指定してください');
  const names = values.rows?.split(',') ?? rowsFor(values.card!), levels = parseLevels(values.level), stages = parseStages(values.stage), games = Number(values.games), seed0 = Number(values.seed);
  if (!Number.isInteger(games) || games < 1 || !Number.isInteger(seed0)) throw new Error('--games と --seed は整数で指定してください');
  const sets = parseSets(values.set), rules = [...withDeep(levels, parseRules(values.rule)), HOOKS_RULE], dirs = [prepareDir(sets, rules)], started = Date.now();
  try {
    const { E, cpu } = await importFrom(dirs[0]), rows = names.map((x) => parseRow(E, x));
    const blankOf = (sides: [PlaySide, PlaySide]): string => (isEven(sides) && !drops(sides[0]) && addedOf(E, sides[0]).length ? sides[0].cards.map((id) => (E.DECK.includes(id) ? id : BLANK.card)).join('+') : '');
    const blanks = [...new Set(rows.map(blankOf).filter(Boolean))];
    if (blanks.length) dirs.push(prepareDir(sets, [...rules, BLANK.rule]));
    const runs = levels.flatMap((level): Run[] => {
      const suffix = levels.length > 1 ? `（${SIM_LEVEL_SHORT[level] ?? level}）` : '';
      return [...rows.map((sides, k) => ({ name: names[k] + suffix, sides, level, blank: false })), ...blanks.map((x) => { const side: PlaySide = { cards: x.split('+') as CardId[], hows: [] }; return { name: `${BLANK.name}${addedOf(E, side).length}枚${suffix}`, sides: [side, side] as Run['sides'], level, blank: true }; })];
    });
    const jobs = runs.flatMap(({ sides, level, blank }) => stages.flatMap((stage) => Array.from({ length: games }, (_, i): Job => {
      const seed = seed0 + i, mark: Seat = seed % 2 ? 0 : 1;
      return { dir: dirs[blank ? 1 : 0], t: { stage, seed, mark, level, sides, decks: playDecks(E, i, mark, sides) } };
    })));
    const got = new Array<PlayGame>(jobs.length), per = games * stages.length;
    let done = 0;
    await runPool<Job, PlayGame>(new URL(import.meta.url), { playGames: true }, jobs, Number(values.jobs), (i, g) => { got[i] = g; if (progressStep(++done, jobs.length)) process.stderr.write(`${done}/${jobs.length} 局\n`); });

    const out = runs.map((_, k) => got.slice(k * per, (k + 1) * per)), first = (k: number) => runs.findIndex((r) => r.level === runs[k].level);
    const columns = runs.map(({ name }, k) => (out[k][0].scene ? sceneColumn(name, out[k].map((g) => g.scene!)) : null));
    const groups: ColumnGroup[] = runs.flatMap((r, k) => (r.blank ? [{ from: columns[k]!, to: runs.flatMap((x, i) => (!x.blank && x.level === r.level && blankOf(x.sides) === r.sides[0].cards.join('+') ? [columns[i]!] : [])) }] : []));
    const scenes = (brief: boolean) => (groups.length ? ['', '', '## 場面（空のカードとの差）', '', ...groupNotes(groups).map((x) => `- ${x}`), '', sceneTable(groups, brief)].join('\n') : '');
    const uses = runs.flatMap(({ name, sides, blank }, k) => (blank ? [] : ([0, 1] as const).flatMap((s) => useRow(name, sides[s], out[k], s))));
    const head = [
      '# カードの使い方と守り方の違い（npm run balance:plays）', '',
      `コンピュータ ${cpu.CPU_VERSION}（${levels.map((x) => SIM_LEVEL_NAMES[x]).join('と、')}）、ルールの版 ${E.RULE_VERSION}、上書き ${[...values.rule, ...values.set].join('・') || 'なし'}、組ごとに ${per} 局（勝率の標準偏差 ${(50 / Math.sqrt(per)).toFixed(1)} ポイント、種 ${seed0} から）、${((Date.now() - started) / 1000).toFixed(0)} 秒`, '',
      `「1行目との差」は、同じ種の対戦を組にしたポイントの差と、その偶然の幅（標準偏差）。${MARK} は幅の ${MARK_Z} 倍を超えた差`, '',
      '| 測る側:相手 | 測る側の勝率 | 1行目との差 | 決着の手番 | 手番の上限まで |', '|---|---:|---:|---:|---:|',
      ...runs.map(({ name }, k) => `| ${name} | ${pct(mean(out[k].map((g) => g.score)))} | ${first(k) === k ? '－' : scoreGap(out[first(k)], out[k], games)} | ${mean(out[k].map((g) => g.turns)).toFixed(1)} | ${pct(mean(out[k].map((g) => Number(g.limit))))} |`),
      ...(uses.length ? ['', '## 測るカードの使われ方', '',
        `「使った割合」は、引いたうちの割合。「Lv」は使う前のランナーのレベル（いなければ 0）。「当たった敵」から「倒れた自分」までは、使ったときに耐久の減った敵・倒した敵・倒れた自分のユニットの、1回あたりの数。「${NEAR}マス以内」は、持って始めた手番のうち、相手のランナーが自分のランナーから${NEAR}マス以内にいた割合`, '',
        `| 測る側:相手 | 席 | 引いた（1局） | 使った（1局） | 使った割合 | 相手の Lv | 自分の Lv | 払った CPU | 当たった敵 | 倒した敵 | 倒れた自分 | ${NEAR}マス以内 |`, `|---|---|${'---:|'.repeat(10)}`, ...uses] : []),
    ];
    const counts = [
      ...stallTable(runs.map(({ name }, k) => ({ name, games: out[k].map((g) => g.stall) }))),
      ...ransomTable(runs.flatMap(({ name }, k) => (out[k][0].ransoms ? [{ name, games: out[k].map((g) => g.ransoms!) }] : []))),
      ...pressTable(runs.flatMap(({ name }, k) => (out[k][0].press ? [{ name, games: out[k].map((g) => g.press!) }] : []))),
      ...runs.flatMap(({ name, sides, blank }, k) => (blank ? [] : [...(isEven(sides) ? throttleTable(name, out[k].flatMap((g) => g.throttle ?? []), per) : []), ...pitTable(name, out[k].flatMap((g) => g.pits ?? []), per)])),
      ...swapTable(runs.flatMap(({ name }, k) => (out[k][0].swaps ? [{ name, games: out[k].map((g) => g.swaps!) }] : []))),
      ...bombTable(runs.flatMap(({ name }, k) => (out[k][0].bombs ? [{ name, games: out[k].map((g) => g.bombs!) }] : []))),
    ];
    if (values.json) writeFileSync(values.json, JSON.stringify(columns.filter(Boolean), null, 1));
    writeReport(values.out, [...head, ...counts].join('\n') + scenes(false));
    console.log(`${head.join('\n')}${scenes(true)}\n\n${counts.length ? 'カードごとに数えたものと、' : ''}全部の表: ${values.out}（要る行だけを読む）`);
  } finally {
    for (const d of dirs) removeDir(d);
  }
}

if (isMainThread && process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e: Error) => { console.error(e.message); process.exit(1); });
}
