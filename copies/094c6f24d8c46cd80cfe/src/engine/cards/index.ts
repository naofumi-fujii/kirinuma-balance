import { balancerCard } from './balancer.ts';
import { bluescreenCard } from './bluescreen.ts';
import { bruteCard } from './brute.ts';
import { c2Card } from './c2.ts';
import { ddosCard } from './ddos.ts';
import { downgradeCard } from './downgrade.ts';
import { escalateCard } from './escalate.ts';
import { factoryCard } from './factory.ts';
import { forkbombCard } from './forkbomb.ts';
import { healCard } from './heal.ts';
import { heavyCard } from './heavy.ts';
import { hexbombCard } from './hexbomb.ts';
import { jabCard } from './jab.ts';
import { killCard } from './kill.ts';
import { levelupCard } from './levelup.ts';
import { lockoutCard } from './lockout.ts';
import { lungeCard } from './lunge.ts';
import { oilCard } from './oil.ts';
import { overclockCard } from './overclock.ts';
import { pierceCard } from './pierce.ts';
import { pingCard } from './ping.ts';
import { potCard } from './pot.ts';
import { rallyCard } from './rally.ts';
import { ransomwareCard } from './ransomware.ts';
import { restoreCard } from './restore.ts';
import { rootCard } from './root.ts';
import { shoveCard } from './shove.ts';
import { supplyCard } from './supply.ts';
import { swapCard } from './swap.ts';
import { sweepCard } from './sweep.ts';
import { tarpitCard } from './tarpit.ts';
import { throttleCard } from './throttle.ts';
import { timebombCard } from './timebomb.ts';
import { towerCard } from './tower.ts';
import { twinCard } from './twin.ts';
import { zerodayCard } from './zeroday.ts';
import { zeroshotCard } from './zeroshot.ts';
import { energyRule } from '../energy.ts';
import { choosesCpu, RULE_VERSION } from '../rule-version.ts';
import type { EnergyRule } from '../energy.ts';
import type { CardDef, Game, Player, Seat, Pos } from '../types.ts';

const CARD_TABLE = {
  heavy: heavyCard,
  jab: jabCard,
  sweep: sweepCard,
  twin: twinCard,
  shove: shoveCard,
  lunge: lungeCard,
  swap: swapCard,
  pot: potCard,
  pierce: pierceCard,
  levelup: levelupCard,
  heal: healCard,
  supply: supplyCard,
  rally: rallyCard,
  oil: oilCard,
  tower: towerCard,
  root: rootCard,
  kill: killCard,
  factory: factoryCard,
  c2: c2Card,
  brute: bruteCard,
  escalate: escalateCard,
  restore: restoreCard,
  throttle: throttleCard,
  tarpit: tarpitCard,
  timebomb: timebombCard,
  balancer: balancerCard,
  downgrade: downgradeCard,
  bluescreen: bluescreenCard,
  lockout: lockoutCard,
  overclock: overclockCard,
  hexbomb: hexbombCard,
  forkbomb: forkbombCard,
  ransomware: ransomwareCard,
  ping: pingCard,
  zeroday: zerodayCard,
  ddos: ddosCard,
  zeroshot: zeroshotCard,
} satisfies Record<string, CardDef>;
export type CardId = keyof typeof CARD_TABLE;
export const CARDS: Record<CardId, CardDef> = CARD_TABLE;

export const maxCost = (p: Pick<Player, 'free' | 'cap'>): 0 | 1 | null => (p.free ? 0 : p.cap ?? null);
export const baseCost = (S: Pick<Game, 'rules'>, id: CardId): number => {
  const { cost, costUntil: old } = CARDS[id];
  return old && (S.rules ?? RULE_VERSION) <= old.rules ? old.cpu : cost;
};
export const cardCost = (S: Pick<Game, 'players' | 'energyMode' | 'rules'>, s: Seat, id: CardId): number => {
  if (CARDS[id].anyCpu) return choosesCpu(S) ? baseCost(S, id) : Math.max(baseCost(S, id), S.players[s].energy);
  return energyRule(S).inf ? 0 : Math.min(baseCost(S, id), maxCost(S.players[s]) ?? Infinity);
};
export const cpuPaid = (S: Game, s: Seat, id: CardId, a: Pos[], want = S.players[s].energy): number => {
  const { anyCpu } = CARDS[id], cost = baseCost(S, id);
  return anyCpu && choosesCpu(S) ? cost * Math.min(Math.floor(want / cost), anyCpu(S, s, a)) : cardCost(S, s, id);
};
export { crashTargets } from './bluescreen.ts';
export { downgradedLv } from './downgrade.ts';
export { escalatedLv, escalateTop } from './escalate.ts';
export { forkTargets } from './forkbomb.ts';
export const anyCpuPower = (id: CardId, n: number): number => Math.floor(n / CARDS[id].cost);
export const cardText = (id: CardId, R: EnergyRule): string => CARDS[id].textOf?.(R) ?? CARDS[id].text;

export function legalTargets(S: Game, s: Seat, uid: number, args: Pos[]): Pos[] {
  const c = S.players[s].hand.find((h) => h.uid === uid);
  if (!c) return [];
  const step = CARDS[c.id].steps[args.length];
  return step ? step(S, s, args) : [];
}
