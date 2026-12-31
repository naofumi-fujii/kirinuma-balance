# kirinuma-balance

Balance check for the turn-based hacking tactics game "kirinuma": the rules, the computer player, and the script that plays computer-vs-computer games and compares the win rates with the targets.

Everything here is generated from the game's own repository, so changes made here are overwritten by the next copy.

## Run it

Node.js 24. There is nothing to install.

```bash
# All games on this machine (add --scale 0.01 for a quick try)
node scripts/balance/check.ts

# Split into 3 parts, then merge them into the same table
node scripts/balance/check.ts --shard 1/3
node scripts/balance/check.ts --shard 2/3
node scripts/balance/check.ts --shard 3/3
node scripts/balance/check.ts --merge
```

On GitHub, start the `balance-check` workflow by hand. It plays the games on 20 machines and shows the table in the run's summary.

## License

No license is granted. You may read the code, but not reuse it.
