import { parseArgs } from 'node:util';
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as E from '../../src/engine.ts';
import { parseCpuLevel, cpuGameOpts, CPU_LEVELS } from '../../src/cpu.ts';
import type { GameOpts } from '../../src/engine.ts';
import { recorder, summarize, report } from './stats.ts';
import { parseStage, stageIdsFor, DEFAULT_STAGE } from '../../src/engine.ts';
import type { GameRecord } from './stats.ts';
import type { Action, EndReason, Seat } from '../../src/engine.ts';

export interface GameRow {
  id: number;
  seed: number;
  moves: string | { seat: Seat; action: Action; timeout?: boolean }[];
  mode: string;
  seats?: string | SeatRow[] | null;
  cpu_seat?: Seat | null;
  cpu_version: string | null;
  cpu_level: string | null;
  winner: Seat | null;
  end_reason: EndReason;
  turns: number;
  started_at: string;
  stage?: string | null;
  turn_limit?: number | null;
  core_hp_max?: number | null;
  summary?: string | null;
  test?: number | null;
  rule_version?: number | null;
  game_mode?: string | null;
  energy_mode?: string | null;
  nest_worms?: number | null;
  botnet?: number | null;
}

export interface SeatRow {
  seat: Seat;
  cpu: number;
  deck?: string | null;
  dopa?: number | null;
}

const ROOT = new URL('../../', import.meta.url);

const SEATS_SQL = "(SELECT json_group_array(json_object('seat', seat, 'cpu', cpu, 'deck', deck, 'dopa', dopa)) FROM game_seats WHERE game_seats.game_id = games.id) AS seats";

export interface RowFilter {
  mode: string;
  since?: string;
  limit?: number | string | false;
  level?: string;
  stage?: string;
  rule?: number;
  coreHp?: number;
  energy?: E.EnergyMode;
  botnet?: E.Botnet;
  includeTest?: boolean;
  room?: string;
}

export function buildQuery(f: RowFilter) {
  const where = f.room ? [`room_id = '${f.room}'`] : conditionsOf(f);
  return `SELECT id, seed, moves, mode, ${SEATS_SQL}, cpu_seat, cpu_version, cpu_level, winner, end_reason, turns, started_at, stage, turn_limit, core_hp_max, summary, test, rule_version, game_mode, energy_mode, nest_worms, botnet FROM games${where.length ? ' WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC${f.limit ? ` LIMIT ${f.limit}` : ''}`;
}

function conditionsOf({ mode, since, level, stage, rule, coreHp, energy = 'std', botnet, includeTest }: RowFilter): string[] {
  const where: string[] = [];
  if (mode !== 'all') where.push(`mode = '${mode}'`);
  if (level) where.push(`cpu_level = '${level}'`);
  if (stage) where.push(stage === DEFAULT_STAGE ? `(stage = '${stage}' OR stage IS NULL)` : `stage = '${stage}'`);
  if (rule !== undefined) where.push(`rule_version = ${Number(rule)}`);
  if (coreHp !== undefined) where.push(`COALESCE(core_hp_max, ${E.LEGACY_CORE_HP}) = ${Number(coreHp)}`);
  if (!includeTest) where.push('(test IS NULL OR test = 0)');
  if (since) where.push(`started_at >= '${since}'`);
  where.push('game_mode IS NULL');
  where.push(energy === 'std' ? 'energy_mode IS NULL' : `energy_mode = '${energy}'`);
  if (botnet) where.push({ off: 'botnet = 0', on: 'nest_worms = 0 AND botnet IS NOT 0', worms: 'nest_worms IS NOT 0' }[botnet]);
  where.push('NOT EXISTS (SELECT 1 FROM game_seats WHERE game_seats.game_id = games.id AND dopa > 0)');
  return where;
}

function roomLine(r: GameRow): string {
  const who = r.mode === 'cpu' ? `コンピュータ（${r.cpu_level}）` : '人どうし';
  return `id ${r.id}: ${r.started_at} 開始、${r.game_mode ?? '2人対戦'}、${who}、${r.stage ?? DEFAULT_STAGE}、${r.winner === null ? '勝者なし' : `席${r.winner} の勝ち`}（${r.end_reason}）、${r.turns} 手番${r.test ? '、試遊' : ''}`;
}

export const botnetOfRow = (r: Pick<GameRow, 'nest_worms' | 'botnet'>): E.Botnet => (r.botnet === 0 ? 'off' : r.nest_worms === 0 ? 'on' : 'worms');

export function filterRows(rows: GameRow[], f: RowFilter) {
  return rows.filter((r) => (f.mode === 'all' || r.mode === f.mode) && (!f.since || r.started_at >= f.since) && (!f.level || r.cpu_level === f.level)
    && (!f.stage || (r.stage ?? DEFAULT_STAGE) === f.stage) && (f.rule === undefined || r.rule_version === f.rule) && (f.coreHp === undefined || (r.core_hp_max ?? E.LEGACY_CORE_HP) === f.coreHp) && (f.includeTest || !r.test) && !r.game_mode && (r.energy_mode ?? 'std') === (f.energy ?? 'std') && (!f.botnet || botnetOfRow(r) === f.botnet) && !seatsOf(r)?.some((s) => s.dopa));
}

export function loadRows(f: RowFilter, { input, save, local }: { input?: string; save?: string; local?: boolean } = {}): GameRow[] {
  if (input && f.room) throw new Error('--room は D1 を読むときだけ使えます（--input の行には部屋の ID がありません）');
  if (input) return filterRows(rowsOf(JSON.parse(readFileSync(input, 'utf8'))), f);
  const sql = buildQuery(f);
  if (!/^SELECT /.test(sql)) throw new Error('SELECT 以外は送りません');
  process.stderr.write(`D1（${local ? '手元' : '本番'}）を読みます: ${sql}\n`);
  const out = execFileSync('npx', ['wrangler', 'd1', 'execute', 'kirinuma', local ? '--local' : '--remote', '--json', '--command', sql], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'],
  });
  const rows = rowsOf(JSON.parse(out));
  if (save) writeFileSync(save, JSON.stringify(rows));
  return rows;
}

export function checkFilterArgs(v: { mode?: string; since?: string; limit?: string; level?: string; stage?: string; rule?: string; 'core-hp'?: string; energy?: string; botnet?: string; room?: string }) {
  if (v.room !== undefined && !/^[a-z0-9]{8,16}$/.test(v.room)) throw new Error('--room は部屋の ID（URL の /r/ の後の、英小文字と数字 8〜16 文字）です');
  if (v.mode && !['all', 'pvp', 'cpu'].includes(v.mode)) throw new Error('--mode は all・pvp・cpu のどれかです');
  if (v.since && !/^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/.test(v.since)) throw new Error('--since は 2026-12-20 か 2026-12-20T09:00:00Z の形で指定してください');
  if (v.limit && !/^\d+$/.test(v.limit)) throw new Error('--limit は整数です');
  if (v.level && !parseCpuLevel(v.level)) throw new Error(`--level は ${CPU_LEVELS.join('・')} のどれかです`);
  if (v.stage && !parseStage(v.stage)) throw new Error(`--stage は ${stageIdsFor('duel').join('・')} のどれかです`);
  if (v['core-hp'] !== undefined && E.parseCoreHp(v['core-hp']) === undefined) throw new Error(`--core-hp は ${E.CORE_HPS.join('・')} のどれかです`);
  if (v.energy !== undefined && !E.parseEnergyMode(v.energy)) throw new Error(`--energy は ${E.ENERGY_MODES.join('・')} のどれかです`);
  if (v.botnet !== undefined && ![...E.BOTNETS, 'all'].includes(v.botnet)) throw new Error(`--botnet は ${E.BOTNETS.join('・')}・all のどれかです`);
  if (v.rule && !/^(\d+|current|all)$/.test(v.rule)) throw new Error('--rule は current・all・ルールの版の数のどれかです');
}

export function ruleOf(x: string | undefined): number | undefined {
  if (!x || x === 'all') return undefined;
  return x === 'current' ? E.RULE_VERSION : Number(x);
}

export function rowsOf(json: unknown): GameRow[] {
  if (Array.isArray(json) && json.length && Array.isArray(json[0]?.results)) return json.flatMap((x: { results: GameRow[] }) => x.results);
  if (Array.isArray(json)) return json;
  throw new Error('読めない形の JSON です（wrangler d1 execute --json の出力か、行の配列を渡してください）');
}

export type ReplayRow = Omit<GameRow, 'cpu_version' | 'cpu_level' | 'started_at'> & Partial<Pick<GameRow, 'cpu_version' | 'cpu_level'>>;

function seatsOf(row: ReplayRow): SeatRow[] | null {
  const seats: SeatRow[] = typeof row.seats === 'string' ? JSON.parse(row.seats) : (row.seats ?? []);
  return seats.length ? seats : null;
}

export function cpuSeatOf(row: ReplayRow): Seat | null {
  if (row.mode !== 'cpu') return null;
  const seats = seatsOf(row);
  if (!seats) return row.cpu_seat ?? null;
  return seats.filter((s) => s.cpu).sort((a, b) => a.seat - b.seat)[0]?.seat ?? null;
}

export function cpuDeckOf(row: ReplayRow): E.CardId[] | null {
  const deck = row.mode === 'cpu' ? seatsOf(row)?.find((s) => s.cpu)?.deck : null;
  return deck ? JSON.parse(deck) : null;
}

function boardOf(row: ReplayRow): GameOpts {
  return { stage: parseStage(row.stage) ?? DEFAULT_STAGE, turnLimit: row.turn_limit === undefined ? E.LEGACY_TURN_LIMIT : (row.turn_limit as GameOpts['turnLimit']), coreHp: row.core_hp_max ?? E.LEGACY_CORE_HP, ...E.botnetOpts(botnetOfRow(row)), ...(row.energy_mode ? { energyMode: E.parseEnergyMode(row.energy_mode) } : {}), ...(row.rule_version && row.rule_version >= E.KEPT_RULES && row.rule_version < E.RULE_VERSION ? { rules: row.rule_version } : {}) };
}

const LEVEL_CARDS_SINCE = 18;
export function gameOptsOf(row: ReplayRow): GameOpts {
  const cpuSeat = cpuSeatOf(row);
  const decks = decksOf(row);
  if (cpuSeat === null) return { ...decks, ...boardOf(row) };
  const level = parseCpuLevel(row.cpu_level);
  const ver = Number(/^v(\d+)$/.exec(row.cpu_version ?? '')?.[1] ?? 0);
  return { ...(level && ver >= LEVEL_CARDS_SINCE ? cpuGameOpts(cpuSeat, level) : { cpuSeats: [cpuSeat] }), ...decks, ...boardOf(row) };
}

function decksOf(row: ReplayRow): Pick<GameOpts, 'decks'> {
  const seats = seatsOf(row) ?? [];
  if (!seats.some((s) => s.deck)) return {};
  const decks: GameOpts['decks'] = [];
  for (const s of seats) decks[s.seat] = s.deck ? JSON.parse(s.deck) : null;
  return { decks };
}

export function recordOf(row: ReplayRow): GameRecord | { error: string } {
  const g = replayRow(row);
  if (!('error' in g) || !row.summary) return g;
  return { ...(JSON.parse(row.summary) as GameRecord), id: row.id, mode: row.mode, cpuSeat: cpuSeatOf(row) };
}

export function recordsOf(rows: ReplayRow[]) {
  const games: GameRecord[] = [], failed: { id: number; error: string }[] = [];
  for (const row of rows) {
    const g = recordOf(row);
    if ('error' in g) failed.push({ id: row.id, error: g.error });
    else games.push(g);
  }
  return { games, failed };
}

export function replayRow(row: ReplayRow): GameRecord | { error: string } {
  const cpuSeat = cpuSeatOf(row);
  const S = E.createGame(row.seed, gameOptsOf(row));
  const rec = recorder(E, S, { id: row.id, mode: row.mode, cpuSeat });
  const moves: Exclude<GameRow['moves'], string> = typeof row.moves === 'string' ? JSON.parse(row.moves) : row.moves;
  for (const [i, m] of moves.entries()) {
    const r = rec.step(m.seat, m.action, m.timeout ? { timeout: true } : {});
    if (!r.ok) return { error: `${i + 1}手目が打てません（${r.error}）` };
  }
  if (row.end_reason === 'abandoned' && !S.result) {
    E.abandon(S);
  }
  if (row.end_reason === 'restart' && !S.result) {
    E.restart(S, S.cur);
  }
  const res = S.result;
  if (!res || res.winner !== row.winner || res.reason !== row.end_reason || res.turn !== row.turns) {
    return { error: `結果が記録と違います（記録: ${row.winner}/${row.end_reason}/${row.turns}、再現: ${res ? `${res.winner}/${res.reason}/${res.turn}` : '終わらない'}）` };
  }
  return rec.game();
}

async function main() {
  const { values } = parseArgs({
    options: {
      mode: { type: 'string', default: 'all' },
      since: { type: 'string' },
      limit: { type: 'string' },
      level: { type: 'string' },
      stage: { type: 'string' },
      rule: { type: 'string' },
      'core-hp': { type: 'string' },
      energy: { type: 'string' },
      botnet: { type: 'string', default: 'on' },
      'include-test': { type: 'boolean' },
      room: { type: 'string' },
      input: { type: 'string' },
      save: { type: 'string' },
      json: { type: 'string' },
      local: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(`使い方: npm run balance:d1 -- [--mode all|pvp|cpu] [--since 2026-12-20] [--limit 500] [--level ${CPU_LEVELS.join('|')}] [--stage standard] [--rule current|all|10] [--core-hp 40] [--energy std|more|inf] [--botnet off|on|worms|all] [--include-test] [--room 部屋のID] [--local] [--save 行.json] [--input 行.json] [--json 出力.json]
  本番の D1（--remote）から games を SELECT で読み、今のルールで打ち直して集計する。
  --mode   pvp = 人どうし、cpu = 人とコンピュータ、all = 両方（既定）
  --since  この日時（ISO 8601、UTC）以降に始まった対戦だけ
  --limit  新しい方からこの数だけ
  --level  コンピュータの強さがこれの対戦だけ（人とコンピュータの対戦に絞られる）
  --stage  このステージの対戦だけ（${stageIdsFor('duel').join('・')}）
  --rule   このルールの版（src/engine.ts の RULE_VERSION）の対戦だけ。current は今の版（${E.RULE_VERSION}）。既定は all（絞らない）
  --core-hp コアサーバーの耐久がこれの対戦だけ（${E.CORE_HPS.join('・')}）。標準は ${E.BASE_HP}（2026-12-29 までは 40）。既定は絞らない
  --energy CPU の形がこれの対戦だけ（std = CPU 3、more = CPU 7、inf = CPU なし）。既定は std で、ほかの形は混ぜない。形ごとの比較は npm run balance:forms
  --botnet 対戦の設定「ボットネット」がこれの対戦だけ（off = なし、on = あり、worms = ワームも出る。設定を選べる前の対戦はどれも worms）。既定は、対戦の最初の設定と同じ on。all は混ぜて数える
  --include-test 試遊の記録（test = 1）も数える
  --room   この部屋の ID（URL の /r/ の後）の対戦をすべて一覧にしてから、2人対戦を集計する。試遊・観戦・4人の対戦も出し、--limit のほかの絞り込みは見ない。部屋の ID は、2027-01-01 の途中より前に終わった対戦には残っていない
  --local  本番ではなく手元の D1（wrangler dev の）を読む
  --save   読んだ行を JSON に保存する（--input で読み直せる）
  --input  D1 を読まずに、保存した行（wrangler d1 execute --json の出力でもよい）を使う
  --json   集計と1局ごとの記録を JSON で書き出す`);
    return;
  }
  checkFilterArgs(values);
  const filter: RowFilter = values.room ? { mode: 'all', room: values.room, limit: values.limit && Number(values.limit) } : { mode: values.mode, since: values.since, limit: values.limit && Number(values.limit), level: values.level, stage: values.stage, rule: ruleOf(values.rule), coreHp: E.parseCoreHp(values['core-hp']), energy: E.parseEnergyMode(values.energy), botnet: E.BOTNETS.find((b) => b === values.botnet), includeTest: values['include-test'] };
  const found = loadRows(filter, { input: values.input, save: values.save, local: values.local });
  if (values.room) console.log(`部屋 ${values.room} の記録: ${found.length} 局\n${found.map((r) => `  ${roomLine(r)}\n`).join('')}`);
  const rows = found.filter((r) => !r.game_mode);
  if (values.room && !rows.length) return;

  const { games, failed } = recordsOf(rows);
  if (!games.length) {
    console.log(`再現できた対戦がありません（読んだ ${rows.length} 局、再現できなかった ${failed.length} 局）`);
    return;
  }
  const hps = new Map<number, number>();
  for (const r of rows) { const hp = r.core_hp_max ?? E.LEGACY_CORE_HP; hps.set(hp, (hps.get(hp) ?? 0) + 1); }
  const notes = [
    `D1 の games（${values.room ? `部屋: ${values.room}` : `mode: ${values.mode}${values.level ? `、強さ: ${values.level}` : ''}${values.since ? `、${values.since} 以降` : ''}`}${values.limit ? `、新しい方から ${values.limit} 局` : ''}）`,
    `読んだ ${rows.length} 局のうち、今のルールで記録どおりに再現できたか、記録のときの結果のまとめがある ${games.length} 局を数えた（数えなかった ${failed.length} 局は、ルールが変わる前でまとめも無い対戦など）`,
    `読んだ対戦のコアサーバーの耐久: ${[...hps].sort(([a], [b]) => a - b).map(([hp, n]) => `${hp} が ${n} 局`).join('・')}（--core-hp で絞れる）`,
    `ボットネット: ${filter.botnet ? E.BOTNET_NAMES[filter.botnet] : 'すべての設定'}（--botnet で選ぶ）`,
  ];
  const limits = new Set(rows.map((r) => (r.turn_limit === undefined ? E.TURN_LIMIT : r.turn_limit)));
  const sum = summarize(E, games, limits.has(null) ? null : Math.max(...[...limits].map(Number)));
  console.log(report(E, sum, { title: 'D1 の対戦', notes, usedWin: true }));
  if (failed.length) process.stderr.write(`再現できなかった対戦（先頭10局）:\n${failed.slice(0, 10).map((f) => `  id ${f.id}: ${f.error}`).join('\n')}\n`);
  if (values.json) writeFileSync(values.json, JSON.stringify({ notes, summary: sum, games, failed }, null, 1));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e: Error) => { console.error(e.message); process.exit(1); });
}
