import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { progressStep } from './report.ts';
import { keyOf } from './store.ts';

export const SHARD_OPTIONS = {
  shard: { type: 'string' },
  merge: { type: 'boolean' },
  dir: { type: 'string', default: '.balance/shards' },
} as const;
export const SHARD_HELP = `  --shard  何台かの計算機に分けて打つときの、この台の分だけを打つ（3/20 は、20台のうちの3台目）。表は作らず、1局ずつの結果を --dir に書く
  --merge  対戦を打たずに、--dir にある全部の台の結果を集めて、分けずに打ったときと同じ表にする。ほかの引数は、打ったときと同じものを渡す
  --dir    台ごとの結果を置くディレクトリ（既定 ${SHARD_OPTIONS.dir.default}）`;

export type Part = { kind: 'shard'; shard: number; shards: number; dir: string } | { kind: 'merge'; dir: string };

export function parseShard(s: string) {
  const [, a, b] = /^(\d+)\/(\d+)$/.exec(s) ?? [];
  const shard = Number(a), shards = Number(b);
  if (!(shard >= 1 && shard <= shards)) throw new Error(`--shard の形が違います: ${s}（例: 3/20 は、20台に分けた3台目）`);
  return { shard, shards };
}
export function partOf(values: { shard?: string; merge?: boolean; dir: string }): Part | null {
  if (values.shard && values.merge) throw new Error('--shard と --merge は、一緒には使えません');
  if (values.shard) return { kind: 'shard', ...parseShard(values.shard), dir: values.dir };
  return values.merge ? { kind: 'merge', dir: values.dir } : null;
}

export const shardIds = (total: number, shard: number, shards: number) => Array.from({ length: total }, (_, i) => i).filter((i) => (i + Math.floor(i / shards)) % shards === shard - 1);

export interface ShardFile<R> { shard: number; shards: number; key: string; total: number; secs: number; cpuSecs: number; games: [number, R][] }

export function mergeShards<R>(files: ShardFile<R>[], key: string, total: number): R[] {
  const same = (f: ShardFile<R>) => JSON.stringify([f.shards, f.key, f.total]);
  if (files.some((f) => same(f) !== same(files[0]))) throw new Error('条件（台数・引数・ルールかコンピュータの版）の違う結果が混ざっています');
  if (files[0].key !== key || files[0].total !== total) throw new Error(`対戦の一覧が打ったときと違います（打ったとき ${files[0].total} 局、今 ${total} 局）。--merge には、打ったときと同じ引数を渡してください`);
  const results = new Map<number, R>();
  for (const [i, r] of files.flatMap((f) => f.games)) {
    if (!(i >= 0 && i < total) || results.has(i)) throw new Error(`対戦 ${i} の結果が${results.has(i) ? '2つあります' : '一覧にありません'}`);
    results.set(i, r);
  }
  if (results.size < total) throw new Error(`${total - results.size} 局の結果が足りません（${files[0].shards} 台のうち、届いたのは ${files.map((f) => f.shard).sort((a, b) => a - b).join('・')} 台目）`);
  return Array.from({ length: total }, (_, i) => results.get(i)!);
}

export interface Split<R> { results: R[]; secs: number; machines: { count: number; cpuSecs: number } | null }
export const timeText = (split: Split<unknown> | null, started: number) => (split?.machines ? `${split.secs.toFixed(0)} 秒（${split.machines.count} 台に分けて打った。いちばん長くかかった台のもの）` : `${((Date.now() - started) / 1000).toFixed(0)} 秒`);

export async function playSplit<R>(part: Part | null, of: unknown, tasks: readonly unknown[], play: (ids: number[], done: (id: number, r: R) => void) => Promise<unknown>): Promise<Split<R> | null> {
  const key = keyOf([of, ...tasks].map((x) => JSON.stringify(x))), total = tasks.length;
  if (part?.kind === 'merge') {
    const names = readdirSync(part.dir).filter((f) => f.endsWith('.bin'));
    if (!names.length) throw new Error(`${part.dir} に、台ごとの結果がありません`);
    const files = names.map((f): ShardFile<R> => deserialize(readFileSync(join(part.dir, f))));
    return { results: mergeShards(files, key, total), secs: Math.max(...files.map((f) => f.secs)), machines: { count: files[0].shards, cpuSecs: files.reduce((a, f) => a + f.cpuSecs, 0) } };
  }
  const ids = part ? shardIds(total, part.shard, part.shards) : tasks.map((_, i) => i), results = new Map<number, R>(), started = Date.now();
  await play(ids, (id, r) => {
    results.set(id, r);
    if (process.stderr.isTTY) process.stderr.write(`\r${results.size}/${ids.length} 局${results.size === ids.length ? '\n' : ''}`);
    else if (progressStep(results.size, ids.length)) process.stderr.write(`${results.size}/${ids.length} 局\n`);
  });
  const secs = (Date.now() - started) / 1000, games = ids.map((i): [number, R] => [i, results.get(i)!]);
  if (!part) return { results: games.map(([, r]) => r), secs, machines: null };
  const { user, system } = process.cpuUsage(), cpuSecs = (user + system) / 1e6, file = join(part.dir, `${part.shard}-of-${part.shards}.bin`);
  mkdirSync(part.dir, { recursive: true });
  writeFileSync(file, serialize({ shard: part.shard, shards: part.shards, key, total, secs, cpuSecs, games } satisfies ShardFile<R>));
  console.log(`${part.shards} 台のうちの ${part.shard} 台目: ${games.length} 局、${secs.toFixed(0)} 秒、CPU の時間 ${cpuSecs.toFixed(0)} 秒\n1局ずつの結果: ${file}`);
  return null;
}
