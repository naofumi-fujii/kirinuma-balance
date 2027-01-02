import { cpSync, existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type * as Cpu from '../../src/cpu.ts';
import type { EngineModule } from './stats.ts';
import type { Build, CardId } from '../../src/engine.ts';
import './notice.ts';
import { patchRules, patchCpu } from './rules.ts';
import { keyOf } from './store.ts';

export type CpuModule = typeof Cpu;
export interface SetOption { key: string; value: number }

const ROOT = new URL('../../', import.meta.url);
const ENGINE = new URL('src/engine.ts', ROOT);
const CPU = new URL('src/cpu.ts', ROOT);
const RULE_FILES = ['src/engine', 'src/engine.ts', 'src/cpu.ts', 'src/review.ts'];
const SETS_FILE = 'sets.json';

const SAVE = process.env.BALANCE_SAVE_COPIES, USE = process.env.BALANCE_USE_COPIES;
function handOver(id: unknown[], make: () => string): string {
  const name = keyOf([JSON.stringify(id)]);
  if (USE && !existsSync(join(USE, name))) throw new Error(`作っておいた写しがありません: ${JSON.stringify(id)}`);
  const dir = USE ? mkdtempSync(join(tmpdir(), 'kirinuma-copy-')) : make();
  if (USE) cpSync(join(USE, name), dir, { recursive: true });
  else if (SAVE) cpSync(dir, join(SAVE, name), { recursive: true });
  return dir;
}
const refs = new Map<string, string>();

export function readEngine(root: URL = ROOT): string {
  const parts = readdirSync(new URL('src/engine/', root), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).map((f) => `src/engine/${f}`).sort();
  return ['src/engine.ts', ...parts].map((f) => `//@file ${f}\n${readFileSync(new URL(f, root), 'utf8')}`).join('');
}
function writeEngine(dir: string, src: string) {
  for (const part of src.split(/^\/\/@file /m).slice(1)) {
    const nl = part.indexOf('\n'), file = join(dir, part.slice(0, nl));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, part.slice(nl + 1));
  }
}

export const SET_HELP = `--set の書き方（何度でも指定できる）:
  NAME=数         src/engine/constants.ts などの定数（例: TOWER_HP=15, TOWER_DMG=3, BASE_HP=60, TURN_LIMIT=80）
  card.<id>.dmg=数   カードの与えるダメージ（例: card.pot.dmg=2, card.twin.dmg=2）
  card.<id>.cost=数  カードのコスト（例: card.pot.cost=3）
  unit.<id>.hp=数    botの耐久（例: unit.guard.hp=7）
  build.<id>.hp=数   設備の耐久（例: build.c2.hp=8。C2_HP=8 と同じ。コアサーバーは BASE_HP）
  WORM_HP=数 / WORM_ATK=数  ワームの耐久とダメージ（ボットネットの耐久は NEST_HP）
  <id> は、カードは src/engine/cards/ のファイル名、ほかは src/engine/defs.ts の UNIT・BUILD のキー（pot=ロジックボム, twin=二重エクスプロイト, tower=IPS など）
  今のルールの対戦に効かない書き方（前の版だけで使う数など）と、読み込んだルールが頼んだ数になっていないときは、エラーで止まる
  ⚡7・⚡∞ の対戦では、src/engine/energy.ts の ENERGY_RULES に直接書いた数（コアサーバーの耐久など）のほうが使われ、定数を変えても効かない`;

const CARD_DMG: Record<string, string> = { jab: 'JAB_DMG', lunge: 'LUNGE_DMG' };
const BLOCKS: Record<string, string> = { unit: 'UNIT', build: 'BUILD' };
const OLD_ONLY = '前の版のルールだけで使う数です', WORMS_ONLY = 'ボットネットがワームを出すとき（「ワームも出る」）だけ使う数です。NEST_WORMS=1 も付けてください', NESTS_ONLY = 'ボットネットが「なし」（NESTS=0）の対戦では使わない数です';
const nestsOnly = (E: EngineModule) => (E.NESTS ? null : NESTS_ONLY);
export const UNUSED: Record<string, (E: EngineModule) => string | null> = {
  NEST_BONUS: (E) => (E.flatNests({}) ? OLD_ONLY : null),
  KILL_TURNS: (E) => (E.killDestroys({}) ? OLD_ONLY : null),
  DASH_COST: (E) => (E.dashReady({}) ? null : OLD_ONLY),
  HERO_LV: (E) => (E.freshAgain({}) ? OLD_ONLY : null),
  SWAP_DMG: (E) => (E.swapOnly({}) ? OLD_ONLY : null),
  LEGACY_CORE_HP: () => OLD_ONLY,
  LEGACY_TURN_LIMIT: () => OLD_ONLY,
  NEST_PERIOD: (E) => (E.NEST_WORMS ? nestsOnly(E) : WORMS_ONLY),
  NEST_FIRST: (E) => (E.NEST_WORMS ? nestsOnly(E) : WORMS_ONLY),
  NEST_WORMS: nestsOnly, NEST_HP: nestsOnly, NEST_CPU: nestsOnly, NEST_DRAW: nestsOnly, NEST_RESPAWN: nestsOnly,
};

export function parseSets(list: string[]): SetOption[] {
  return list.map((s) => {
    const m = /^([A-Za-z_][\w.]*)=(-?\d+)$/.exec(s);
    if (!m) throw new Error(`--set の形が違います: ${s}（例: card.pot.dmg=2）`);
    return { key: m[1], value: Number(m[2]) };
  });
}

function replaceChecked(src: string, re: RegExp, fn: (...m: string[]) => string, want: 'one' | 'some', label: string) {
  let n = 0;
  const out = src.replace(re, (...m: string[]) => { n++; return fn(...m); });
  if (n === 0 || (want === 'one' && n > 1)) throw new Error(`${label} の置き換え先が ${n} か所ありました（1か所${want === 'one' ? 'だけ' : '以上'}のはず）`);
  return out;
}

function fieldOf(line: string, field: string, label: string) {
  const now = line.replace(/\b\w+Until: \{[^{}]*\}/g, (m) => ' '.repeat(m.length));
  const found = [...now.matchAll(new RegExp(`\\b${field}: (-?\\d+|[A-Z][A-Z0-9_]*)\\b`, 'g'))];
  if (found.length !== 1) throw new Error(`${label} の置き換え先が ${found.length} か所ありました（1か所だけのはず）`);
  return { at: found[0].index + field.length + 2, text: found[0][1] };
}

const setConst = (src: string, key: string, value: number) => replaceChecked(src, new RegExp(`^((?:export )?const ${key} = )-?\\d+;`, 'gm'), (_, head) => `${head}${value};`, 'one', key);

function setField(src: string, re: RegExp, field: string, value: number, line: string, label: string, start = 0, end = src.length) {
  const found = [...src.slice(start, end).matchAll(re)];
  if (found.length !== 1) throw new Error(`${line} の置き換え先が ${found.length} か所ありました（1か所だけのはず）`);
  const { at, text } = fieldOf(found[0][0], field, label), from = start + found[0].index + at;
  return /^[A-Z]/.test(text) ? setConst(src, text, value) : src.slice(0, from) + value + src.slice(from + text.length);
}

export function patchSource(src: string, sets: SetOption[]) {
  for (const { key: given, value } of sets) {
    const key = CARD_DMG[/^card\.(\w+)\.dmg$/.exec(given)?.[1] ?? ''] ?? given;
    const parts = key.split('.'), [kind, id, field] = parts;
    if (parts.length === 1) { src = setConst(src, key, value); continue; }
    if (kind === 'card' && parts.length === 3) {
      const re = new RegExp(`^export const ${id}Card: CardDef = \\{.*$`, 'gm');
      src = field === 'dmg' ? replaceChecked(src, re, (line) => replaceChecked(line, new RegExp(HIT_DMG, 'g'), (_, a, _n, b) => `${a}${value}${b}`, 'some', key), 'one', `card.${id}`) : setField(src, re, field, value, `card.${id}`, key);
      continue;
    }
    const block = BLOCKS[kind];
    if (parts.length !== 3 || !block) throw new Error(`知らない上書き先です: ${key}`);
    const start = src.search(new RegExp(`^export const ${block}(: [^=]+)? = \\{`, 'm'));
    const end = src.indexOf('\n};', start);
    if (start < 0 || end < 0) throw new Error(`${block} が src/engine/ に見つかりません`);
    src = setField(src, new RegExp(`^  ${id}: \\{.*$`, 'gm'), field, value, `${block}.${id}`, key, start, end);
  }
  return src;
}

const HIT_DMG = /(hit\(S, s, [^,]+, )(\d+)(,)/;

function loadedValues(E: EngineModule, key: string): unknown[] {
  const [kind, id, field] = key.split('.');
  if (!field) return key === 'WORM_HP' ? [E.wormHp({})] : key in E ? [E[key as keyof EngineModule]] : [];
  if (kind === 'build' && field === 'hp') return [E.buildHp({}, id as Build['kind'])];
  if (kind === 'card' && field === 'cost') return [E.baseCost({}, id as CardId)];
  if (kind === 'card' && field === 'dmg') return CARD_DMG[id] ? [E.STD_ENERGY[id as 'jab' | 'lunge']] : [...String(E.CARDS[id as CardId].play).matchAll(new RegExp(HIT_DMG, 'g'))].map((m) => Number(m[2]));
  const def: object | undefined = kind === 'card' ? E.CARDS[id as CardId] : kind === 'unit' ? E.UNIT[id] : E.BUILD[id];
  return [def?.[field as keyof typeof def]];
}

export function checkSets(E: EngineModule, sets: SetOption[]) {
  for (const { key, value } of sets) {
    const unused = UNUSED[key]?.(E);
    if (unused) throw new Error(`--set ${key}=${value} は、変えても何も変わりません（${unused}）`);
    const now = loadedValues(E, key);
    if (now.some((x) => x !== value)) throw new Error(`--set ${key}=${value} が効いていません（読み込んだルールでは ${now.join('・')}）。同じ数を別の --set か --rule でも変えていないかを見てください`);
  }
}

export async function loadRules(sets: SetOption[] = [], rules: string[] = []) {
  const dir = sets.length || rules.length ? prepareDir(sets, rules) : null;
  try { return { ...(await importFrom(dir)), dir }; } catch (e) { removeDir(dir); throw e; }
}

export function prepareDir(sets: SetOption[], rules: string[] = [], root: URL = ROOT) {
  return handOver(['copy', sets, rules, refs.get(root.href) ?? ''], () => makeCopy(sets, rules, root));
}
function makeCopy(sets: SetOption[], rules: string[], root: URL) {
  const src = patchRules(patchSource(readEngine(root), sets), rules);
  const dir = mkdtempSync(join(tmpdir(), 'kirinuma-balance-'));
  writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
  writeEngine(dir, src);
  writeFileSync(join(dir, SETS_FILE), JSON.stringify(sets));
  writeFileSync(join(dir, 'src/cpu.ts'), patchCpu(readFileSync(new URL('src/cpu.ts', root), 'utf8'), rules));
  return dir;
}

export function checkoutRef(ref: string): string {
  const dir = handOver(['ref', ref], () => {
    const tar = execFileSync('git', ['archive', '--format=tar', ref, ...RULE_FILES], { cwd: ROOT, maxBuffer: 1 << 28 });
    const to = mkdtempSync(join(tmpdir(), 'kirinuma-ref-'));
    execFileSync('tar', ['-x', '-C', to], { input: tar });
    return to;
  });
  refs.set(pathToFileURL(join(dir, '/')).href, ref);
  return dir;
}

export function shortRef(ref?: string): string {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
  const dir = handOver(['short', ref ?? ''], () => {
    const to = mkdtempSync(join(tmpdir(), 'kirinuma-short-'));
    writeFileSync(join(to, 'ref.txt'), git('rev-parse', '--short', ref ?? git('merge-base', 'HEAD', 'origin/main')));
    return to;
  });
  try { return readFileSync(join(dir, 'ref.txt'), 'utf8'); } finally { removeDir(dir); }
}

export async function importFrom(dir: string | null): Promise<{ E: EngineModule; cpu: CpuModule }> {
  if (!dir) return { E: await import(ENGINE.href), cpu: await import(CPU.href) };
  const E: EngineModule = await import(pathToFileURL(join(dir, 'src/engine.ts')).href);
  checkSets(E, JSON.parse(readFileSync(join(dir, SETS_FILE), 'utf8')));
  return { E, cpu: await import(pathToFileURL(join(dir, 'src/cpu.ts')).href) };
}

export function removeDir(dir: string | null) {
  if (dir) rmSync(dir, { recursive: true, force: true });
}
