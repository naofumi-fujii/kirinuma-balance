import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMainThread } from 'node:worker_threads';

export const readsHumanGames = (src: string): boolean => /'wrangler'|\bloadRows\b/.test(src);

const { env, argv } = process, name = /scripts\/balance\/([\w-]+)\.ts$/.exec(argv[1] ?? '')?.[1];
if (isMainThread && name && existsSync(join(import.meta.dirname, '..', 'balance-public')) && !env.BALANCE_SAVE_COPIES && !env.CI && !argv.some((x) => ['--help', '-h', '--rules'].includes(x)) && !readsHumanGames(readFileSync(argv[1], 'utf8'))) {
  console.error(`Mac で打ちます。ふだんは、Mac を重くしない npm run balance:remote -- ${name} … を使ってください（引数は同じ。docs/balance.md の「公開リポジトリで打つ」）`);
}
