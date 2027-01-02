import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const reportPath = (name: string) => `.balance/${name}.md`;

export function writeReport(path: string, markdown: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, markdown.endsWith('\n') ? markdown : `${markdown}\n`);
  return path;
}

export const outHelp = (name: string) => `  --out    全体の表を書くファイル（既定 ${reportPath(name)}）。標準出力には要約だけを出す`;

export function progressStep(done: number, total: number) {
  const step = Math.max(1, Math.ceil(total / 10));
  return done % step === 0 || done === total;
}
