import { copyFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker, parentPort } from 'node:worker_threads';
import type { CpuLevel } from '../../src/cpu.ts';
import type { CardTask } from './card-game.ts';
import { prepareDir, readEngine } from './patch.ts';
import type { SetOption } from './patch.ts';
import { keyOf } from './store.ts';

const PLAY_FILES = ['./sim.ts', './card-game.ts', '../../src/playlog.ts'];

export interface Side { name: string; dir: string; key: string }

export function prepareSide(c: { name: string; sets: SetOption[]; rules: string[] }, root = fileURLToPath(new URL('../../', import.meta.url))): Side {
  const from = pathToFileURL(join(root, '/')), dir = prepareDir(c.sets, c.rules, from), at = pathToFileURL(`${dir}/`);
  copyFileSync(join(root, 'src/review.ts'), join(dir, 'src/review.ts'));
  return { name: c.name, dir, key: keyOf([readEngine(at), readFileSync(new URL('src/cpu.ts', at), 'utf8'), ...PLAY_FILES.map((f) => readFileSync(new URL(f, import.meta.url), 'utf8'))]) };
}

export const taskKey = (t: CardTask & { level: CpuLevel }): string => JSON.stringify([t.kind, t.stage, t.energy, t.seed, t.mark, t.level, t.card, t.hold ?? 0, t.decks]);

const AHEAD = 2;
export async function runPool<J, R>(url: URL, data: object, list: readonly J[], jobs: number, done: (i: number, r: R) => void) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(Math.max(1, jobs), list.length) }, () => new Promise<void>((resolve, reject) => {
    const w = new Worker(url, { workerData: data });
    let open = 0;
    const give = () => {
      if (next < list.length) { w.postMessage({ i: next, job: list[next] }); next++; open++; } else if (!open) w.postMessage(null);
    };
    w.on('message', ({ i, r }: { i: number; r: R }) => { open--; done(i, r); give(); });
    w.on('error', reject);
    w.on('exit', (code) => (code ? reject(new Error(`子スレッドが ${code} で終わりました`)) : resolve()));
    for (let k = 0; k < AHEAD; k++) give();
  })));
}
export function servePool<J, R>(play: (job: J) => R | Promise<R>) {
  parentPort!.on('message', async (m: { i: number; job: J } | null) => {
    if (m) parentPort!.postMessage({ i: m.i, r: await play(m.job) }); else parentPort!.close();
  });
}
