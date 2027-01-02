import type { Action, Game, Seat, Unit } from '../../src/engine.ts';
import * as Main from '../../src/engine.ts';
import type { CpuModule } from './patch.ts';
import type { EngineModule } from './stats.ts';

export const MAX_ACTIONS_PER_TURN = 100;
export const MAX_FAILS = 5;

export interface HeroTurn { lv: number; kills: number; steps: number }

export const heroOf = (E: EngineModule, S: Game, s: Seat): Unit | undefined => S.units.find((u) => u.owner === s && E.canSteer(u));

export function finishTurn(E: EngineModule, cpu: CpuModule, S: Game, s: Seat, each?: (before: Unit | undefined, after: Unit | undefined) => void) {
  for (let i = 0, failed = new Set<string>(); !S.result && S.cur === s; i++) {
    const a: Action = i >= MAX_ACTIONS_PER_TURN || failed.size >= MAX_FAILS ? { type: 'end' } : cpu.chooseAction(E.viewFor(S, s), failed) ?? { type: 'end' };
    const u = heroOf(E, S, s), before = u && { ...u };
    if (!E.applyAction(S, s, a).ok) { failed.add(JSON.stringify(a)); continue; }
    each?.(before, S.units.find((x) => x.id === before?.id));
  }
}
export function heroCount(first: Unit | undefined) {
  const t: HeroTurn = { lv: first ? first.lv ?? 1 : 0, kills: 0, steps: 0 };
  return { t, step: (a: Unit | undefined, b: Unit | undefined) => {
    if (!a || !b) return;
    if (!t.lv) t.lv = a.lv ?? 1;
    t.kills += (b.kills ?? 0) - (a.kills ?? 0);
    t.steps += Main.hd(a, b);
  } };
}

export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
export const num = (x: number) => (Number.isNaN(x) ? '－' : x.toFixed(2));
export const pct = (x: number) => (Number.isNaN(x) ? '－' : `${(100 * x).toFixed(1)}%`);
