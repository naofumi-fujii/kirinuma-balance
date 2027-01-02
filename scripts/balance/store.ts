import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

export const KEEP_FILES = 100;

export function keyOf(parts: string[]): string {
  const h = createHash('sha256');
  for (const p of parts) h.update(`${p.length}:`).update(p);
  return h.digest('hex').slice(0, 20);
}

export function storeDir(): string {
  const git = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' }).trim();
  return join(dirname(git), '.balance/games');
}

const fileOf = (dir: string, key: string) => join(dir, `${key}.json.gz`);

export function loadGames<T>(dir: string, key: string): Map<string, T> {
  const file = fileOf(dir, key);
  if (!statSync(file, { throwIfNoEntry: false })) return new Map();
  const now = new Date();
  utimesSync(file, now, now);
  return new Map(Object.entries(JSON.parse(gunzipSync(readFileSync(file)).toString())));
}

export function saveGames<T>(dir: string, key: string, games: Map<string, T>) {
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, `${key}.${process.pid}.tmp`);
  writeFileSync(tmp, gzipSync(JSON.stringify(Object.fromEntries([...loadGames<T>(dir, key), ...games]))));
  renameSync(tmp, fileOf(dir, key));
  const files = readdirSync(dir).filter((f) => f.endsWith('.json.gz')).map((f) => ({ f, at: statSync(join(dir, f)).mtimeMs })).sort((a, b) => b.at - a.at);
  for (const { f } of files.slice(KEEP_FILES)) rmSync(join(dir, f), { force: true });
}
