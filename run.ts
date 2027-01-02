// Runs the measurement written in run.json and keeps everything it printed and wrote in result/.
// SHARD (like 3/16) plays only one part of the games into shards/, and MERGE puts the parts together.
import { spawn } from 'node:child_process';
import { cpSync, createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';

const { script, args, dirs } = JSON.parse(readFileSync('run.json', 'utf8')) as { script: string; args: string[]; dirs: string[] };
const { SHARD, MERGE } = process.env;
const part = SHARD ? ['--shard', SHARD, '--dir', 'shards'] : MERGE ? ['--merge', '--dir', 'shards'] : [];
// Nobody else uses this machine, so a part uses every core. A --jobs written in args comes later and wins
const jobs = SHARD ? ['--jobs', String(availableParallelism())] : [];
for (const d of ['result', ...dirs]) mkdirSync(d, { recursive: true });

const child = spawn('node', [script, ...jobs, ...args, ...part], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, BALANCE_USE_COPIES: 'copies' } });
for (const name of ['stdout', 'stderr'] as const) {
  child[name].pipe(process[name]);
  child[name].pipe(createWriteStream(`result/${name}.txt`));
}
const code = await new Promise<number>((resolve) => child.on('close', (c) => resolve(c ?? 1)));

// A measurement also exits with 1 when a value is out of range. That is a result, not a failure, so only a part that was not played fails the job
if (SHARD) process.exitCode = code;
writeFileSync('result/exit.json', JSON.stringify({ code }));
if (existsSync('.balance')) cpSync('.balance', 'result/balance', { recursive: true, filter: (f) => f !== '.balance/games' });
if (existsSync('docs/card-strength.json')) cpSync('docs/card-strength.json', 'result/card-strength.json');
