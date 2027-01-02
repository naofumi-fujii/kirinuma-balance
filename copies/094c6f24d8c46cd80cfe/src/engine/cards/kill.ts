import { KILL_TURNS } from '../constants.ts';
import { log, ownerLabel, wreck } from '../effects.ts';
import { buildAt, entName } from '../pieces.ts';
import { killDestroys } from '../rule-version.ts';
import { killTargets, tile } from '../targets.ts';
import type { CardDef, Game, Seat, Build } from '../types.ts';

export const killCard: CardDef = { name: '緊急シャットダウン', en: 'Kill Switch', cost: 4, costUntil: { rules: 75, cpu: 1 }, type: '支援', text: '盤のどこにあってもよい敵の設備1つ（コアサーバーは除く）を壊す。', steps: [(S, s) => killTargets(S, s).map(tile)], play: (S, s, a) => shutdown(S, s, buildAt(S, a[0])!) };

function shutdown(S: Game, s: Seat, b: Build) {
  if (killDestroys(S)) { wreck(S, s, b, 'kill'); return; }
  b.off = KILL_TURNS;
  log(S, s, `${ownerLabel(S, b, s)}${entName(b)}を止めた。`);
}
