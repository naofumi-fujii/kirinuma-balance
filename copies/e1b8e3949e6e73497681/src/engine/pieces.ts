import { same, inB, radiusOf, key, allied, hd } from './board.ts';
import { BOT_MOVES, C2_PERIOD, FACTORY_PERIOD, HERO_LV, HERO_MOVES, LEVEL_KILLS, WORM_HP } from './constants.ts';
import { AUTO_NAME, UNIT, BUILD, FOE } from './defs.ts';
import { energyRule } from './energy.ts';
import { blastsAll, dashReady, drainsLead, evenC2, evenFactory, freshAgain, heroCasts, heroSteps, locksHeroes, oneFirewall, RULE_VERSION, slowFactory, soonFactory, toughWorms, twoMoves } from './rule-version.ts';
import { stepTiles } from './targets.ts';
import type { Game, Pos, Piece, Seat, Build, Unit, Foe, HandCard } from './types.ts';

export const unitAt = (S: Game, p: Pos) => S.units.find((u) => same(u, p));
export const buildAt = (S: Game, p: Pos) => S.builds.find((b) => same(b, p));
export const foeAt = (S: Game, p: Pos) => S.foes.find((f) => same(f, p));
export const pieceAt = (S: Game, p: Pos): Piece | undefined => unitAt(S, p) || buildAt(S, p) || foeAt(S, p);
export const passable = (S: Game, p: Pos) => inB(p.q, p.r, radiusOf(S)) && S.terrain[key(p)] !== '#';
export const isEmpty = (S: Game, p: Pos) => passable(S, p) && !pieceAt(S, p);
export const baseOf = (S: Game, s: Seat): Build => S.builds.find((b) => b.kind === 'base' && b.owner === s) ?? S.fallen?.find((x) => x.seat === s)?.base!;
export const isNeutral = (e: Piece) => e.owner === null;
export const unitLv = (u: Piece) => (UNIT[u.kind]?.leveled ? u.lv ?? 1 : 0);
export const killsToward = (u: Piece) => (u.kills ?? 0) % LEVEL_KILLS;
export const unitPower = (S: Pick<Game, 'rules'>, u: Piece): number => ((heroSteps(S) ? canSteer(u) : unitLv(u) >= 2) ? unitLv(u) : 0);
export const unitAura = (S: Pick<Game, 'rules'>, u: Piece): number => (heroSteps(S) ? 0 : unitPower(S, u));
export const stepDmg = (S: Pick<Game, 'rules'>, u: Piece): number => (heroSteps(S) && !isSick(u) ? unitPower(S, u) : 0);
export const canIntrude = (u: Piece) => unitLv(u) > 0 && !u.auto;
export const canMove = (u: Piece) => !UNIT[u.kind]?.immobile;
export const canSteer = (u: Piece) => canMove(u) && !u.auto;
export const isSick = (u: Piece) => !!u.sick;
export const isCaster = (S: Pick<Game, 'rules'>, u: Piece): boolean => !!UNIT[u.kind] && (canSteer(u) || !heroCasts(S));
export const canCast = (S: Pick<Game, 'rules'>, u: Piece): boolean => isCaster(S, u) && !isSick(u);
export const isArmed = (b: Piece) => !b.off && !isSick(b);
export const isFresh = (u: Piece) => isSick(u) || !!u.fresh;
export const moveTargets = (S: Game, u: Unit) => (canSteer(u) && !isSick(u) ? stepTiles(S, u.owner, u) : []);
export const movesPerTurn = (S: Pick<Game, 'rules'>): number => (twoMoves(S) ? BOT_MOVES : 1);
export const canMoveAgain = (u: Unit): boolean => !u.throttled && !u.stuck && canSteer(u);
export const isLocked = (S: Pick<Game, 'rules'>, u: Piece): boolean => !!u.throttled && locksHeroes(S);
export const againLeft = (S: Pick<Game, 'rules'>, u: Unit): number => (canMoveAgain(u) && unitLv(u) >= (freshAgain(S) ? 1 : HERO_LV) ? HERO_MOVES - (u.again ?? 0) : 0);
export const canDash = (S: Game, u: Unit): boolean => dashReady(S) && !u.dashed && canSteer(u) && !isSick(u) && S.players[u.owner].energy >= energyRule(S).dash;
export const canStep = (S: Game, u: Unit): boolean => canSteer(u) && !isSick(u) && (u.moves > 0 || canDash(S, u));
export const isFixture = (e: Piece) => !!BUILD[e.kind] || !!FOE[e.kind]?.nest;
export const hasBuild = (S: Pick<Game, 'builds'>, s: Seat, kind: Piece['kind']) => S.builds.some((b) => b.owner === s && b.kind === kind);
export const spawnEvery = (S: Pick<Game, 'rules'>, kind: Build['kind']): number => BUILD[kind].blasts?.turns ?? (BUILD[kind].makes ? (evenFactory(S) ? FACTORY_PERIOD : slowFactory(S) ? 5 : 3) : C2_PERIOD);
export const spawnFirst = (S: Pick<Game, 'rules'>, kind: Build['kind']): number => BUILD[kind].blasts?.turns ?? ((BUILD[kind].makes ? !soonFactory(S) : evenC2(S)) ? spawnEvery(S, kind) : 1);
export const buildHp = (S: Pick<Game, 'rules'>, kind: Build['kind']): number => { const { hp, hpUntil } = BUILD[kind]; return hpUntil && (S.rules ?? RULE_VERSION) <= hpUntil.rules ? hpUntil.hp : hp!; };
export const worksAtOnce = (kind: Piece['kind']): boolean => !!(BUILD[kind]?.stops || BUILD[kind]?.blasts || BUILD[kind]?.caps || BUILD[kind]?.drains);
export const drainOf = (S: Pick<Game, 'rules'>, b: Build): number => { const n = BUILD[b.kind].drains ?? 0; return n && !drainsLead(S) ? 1 : n; };
export const drainWhom = (S: Pick<Game, 'rules'>): string => (drainsLead(S) ? '耐久の一番多いコアサーバー' : 'その手番の人のコアサーバー');
export const drainNote = (S: Pick<Game, 'rules'>): string => (drainsLead(S) ? '同じなら、そのすべてに' : '置いた人も、敵も');
export const blastPower = (S: Pick<Game, 'rules'>, kind: Piece['kind']): number => (blastsAll(S) ? BUILD[kind].blasts!.dmg : 8);
export const blastWhom = (S: Pick<Game, 'rules'>): string => (blastsAll(S) ? 'ユニットすべてに、敵味方を問わず' : '敵のユニットすべてに');
export const wormHp = (S: Pick<Game, 'rules'>): number => (toughWorms(S) ? WORM_HP : 3);
export const isSingle = (kind: string) => !!(BUILD[kind] ?? UNIT[kind])?.single;
export const singleIn = (S: Pick<Game, 'rules'>, kind: string) => isSingle(kind) && (!UNIT[kind] || oneFirewall(S));
export const ownsSingle = (S: Pick<Game, 'builds' | 'units' | 'rules'>, s: Seat, kind: Piece['kind']) => singleIn(S, kind) && [...S.builds, ...S.units].some((e) => e.owner === s && e.kind === kind && !e.taken);
export const ownsBot = (S: Pick<Game, 'units'>, s: Seat): boolean => S.units.some((u) => u.owner === s && canSteer(u) && !u.taken);
export const boardCards = (S: Pick<Game, 'builds' | 'units'>, s: Seat): HandCard[] => [...S.builds, ...S.units].flatMap((e) => (e.owner === s && e.card ? [e.card] : []));
export function entName(e: Pick<Piece, 'kind' | 'auto'>) { return e.auto ? AUTO_NAME : UNIT[e.kind] ? UNIT[e.kind].name : BUILD[e.kind] ? BUILD[e.kind].name : FOE[e.kind].name; }

export function enemiesNear(S: Game, s: Seat, p: Pos, r: number): Piece[] {
  return [...S.foes, ...S.units, ...S.builds].filter((e) => !allied(S, s, e.owner) && hd(p, e) <= r);
}
export const alive = (S: Game, e: Piece) => S.units.includes(e as Unit) || S.builds.includes(e as Build) || S.foes.includes(e as Foe);
