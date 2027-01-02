# kirinuma-balance

Balance measurements for the turn-based hacking tactics game "kirinuma": the rules, the computer player, and the scripts that play computer-vs-computer games and count the results.

Everything here is generated from the game's own repository, so changes made here are overwritten by the next copy.

## Run it

Node.js 24. There is nothing to install.

```bash
# All games of the balance check on this machine (add --scale 0.01 for a quick try)
node scripts/balance/check.ts

# Split into 3 parts, then merge them into the same table
node scripts/balance/check.ts --shard 1/3
node scripts/balance/check.ts --shard 2/3
node scripts/balance/check.ts --shard 3/3
node scripts/balance/check.ts --merge
```

## Temporary branches

A branch named `run/...` holds one measurement: the scripts and rules it needs, and `run.json` with its arguments. Pushing the branch starts the measurement on GitHub Actions. The branch is deleted when the measurement ends.

## License

No license is granted. You may read the code, but not reuse it.
