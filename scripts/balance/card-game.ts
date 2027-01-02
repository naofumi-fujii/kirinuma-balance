import type { Action, CardId, EnergyMode, Game, GameOpts, Pos, Seat, StageId } from '../../src/engine.ts';
import { lockMatters } from '../../src/cpu.ts';
import type { CpuLevel } from '../../src/cpu.ts';
import type { CpuModule } from './patch.ts';
import type { EngineModule } from './stats.ts';
import { unhide } from './unhide.ts';

const MAX_ACTIONS_PER_TURN = 100;
const MAX_FAILS = 5;

export type Kind = 'use' | 'swap' | 'force' | 'plain' | 'blank';
export type Reason = 'chose' | 'caster' | 'target' | 'cpu';

export interface CardTask { kind: Kind; card: CardId; energy: EnergyMode; stage: StageId; seed: number; mark: Seat; decks: CardId[][]; hold?: number }
export interface CardGame { score: number; turns: number; drawn: number; played: number; spent: number; kept: Record<Reason, number> }

const NO_CASTER: readonly CardId[] = ['heavy', 'heal', 'kill', 'restore', 'throttle', 'downgrade', 'ping'];

export function hasUse(E: EngineModule, S: Game, s: Seat, uid: number): boolean {
  const id = S.players[s].hand.find((c) => c.uid === uid)!.id, n = E.CARDS[id].steps.length;
  const walk = (args: Pos[]): boolean => (args.length === n ? isUseful(E, S, s, id, args) : E.legalTargets(S, s, uid, args).some((t) => walk([...args, { q: t.q, r: t.r }])));
  return walk([]);
}
function isUseful(E: EngineModule, S: Game, s: Seat, id: CardId, args: Pos[]): boolean {
  if (id === 'pot') return E.enemiesNear(S, s, args[1], 1).length > 0;
  if (id === 'pierce') return E.pierceLine(S, args[0], args[1]).some((t) => E.enemiesNear(S, s, t, 0).length > 0);
  if (id === 'heal') { const e = E.pieceAt(S, args[0])!; return e.hp < e.maxHp; }
  if (id === 'throttle') return lockMatters(S, E.unitAt(S, args[0])!);
  return true;
}

export function keptReason(E: EngineModule, S: Game, s: Seat, uid: number, usable: boolean): Reason {
  if (usable) return 'chose';
  const id = S.players[s].hand.find((c) => c.uid === uid)!.id;
  if (!NO_CASTER.includes(id) && !S.units.some((u) => u.owner === s && E.canSteer(u) && E.canCast(S, u))) return 'caster';
  return hasUse(E, S, s, uid) ? 'cpu' : 'target';
}

export function forcedPlay(E: EngineModule, cpu: CpuModule, S: Game, s: Seat, id: CardId): Action | null {
  let best: Action | null = null, top = -Infinity;
  for (const a of cpu.candidates(S, s)) {
    if (a.type !== 'play' || S.players[s].hand.find((c) => c.uid === a.card)!.id !== id || !isUseful(E, S, s, id, a.targets)) continue;
    const T = E.copyGame(S);
    if (!E.applyAction(T, s, a).ok) continue;
    const v = cpu.evaluate(T, s);
    if (v > top) { top = v; best = a; }
  }
  return best;
}

export function playCard(E: EngineModule, cpu: CpuModule, t: CardTask, level: CpuLevel = cpu.DEFAULT_CPU_LEVEL): CardGame {
  const opts: GameOpts = { stage: t.stage, energyMode: t.energy, decks: t.decks };
  const S = E.createGame(t.seed, opts);
  const deadAt = t.kind === 'use' ? 1 - t.mark : t.kind === 'blank' ? t.mark : null, pile = deadAt === null ? null : S.players[deadAt];
  const dead = pile && [...pile.hand, ...pile.drawPile].find((c) => c.id === t.card)!.uid;
  const g: CardGame = { score: 0, turns: 0, drawn: 0, played: 0, spent: 0, kept: { chose: 0, caster: 0, target: 0, cpu: 0 } };
  const mine = () => S.players[t.mark].hand.filter((c) => c.id === t.card).map((c) => c.uid);
  let turn = -1, count = 0, failed = new Set<string>(), held = new Set<number>(), usable = new Set<number>();
  const drew = () => { const now = mine(); g.drawn += now.filter((x) => !held.has(x)).length; held = new Set(now); };
  drew();
  while (!S.result) {
    if (S.turn !== turn) { turn = S.turn; count = 0; failed = new Set(); usable = new Set(); }
    const seat = S.cur, me = seat === t.mark;
    if (me) for (const uid of mine()) if (!usable.has(uid) && E.cardCost(S, seat, t.card) <= S.players[seat].energy && hasUse(E, S, seat, uid)) usable.add(uid);
    const V = E.viewFor(S, seat);
    if (seat === deadAt) V.players[seat].hand = V.players[seat].hand.filter((c) => c.uid !== dead);
    if (me && t.hold && S.players[seat].energy < t.hold) V.players[seat].hand = V.players[seat].hand.filter((c) => c.id !== t.card);
    let action: Action = failed.size >= MAX_FAILS || count >= MAX_ACTIONS_PER_TURN ? { type: 'end' } : cpu.chooseAction(V, failed, level) || { type: 'end' };
    if (action.type === 'end' && me && t.kind === 'force' && count < MAX_ACTIONS_PER_TURN) action = forcedPlay(E, cpu, S, seat, t.card) ?? action;
    count++;
    const plays = me && action.type === 'play' && held.has(action.card), cost = plays ? E.cardCost(S, seat, t.card) : 0;
    const kept = me && action.type === 'end' ? mine().map((uid) => keptReason(E, S, seat, uid, usable.has(uid))) : [];
    if (action.type === 'end' && seat === deadAt) {
      const p = S.players[seat], i = p.hand.findIndex((c) => c.uid === dead);
      if (i >= 0) p.discard.push(...p.hand.splice(i, 1));
    }
    if (!E.applyAction(S, seat, unhide(S, V, action)).ok) {
      if (action.type === 'end') throw new Error(`種 ${t.seed}: 手番を終えられませんでした`);
      failed.add(JSON.stringify(action));
      continue;
    }
    if (plays) { g.played++; g.spent += S.logs.findLast((l) => l.card)?.cpu ?? cost; }
    for (const r of kept) g.kept[r]++;
    drew();
  }
  const winner = S.result.winner;
  g.score = winner === null ? 0.5 : winner === t.mark ? 1 : 0;
  g.turns = S.result.turn;
  return g;
}
