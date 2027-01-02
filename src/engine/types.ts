import type { CardId } from './cards/index.ts';
import type { EnergyMode, EnergyRule } from './energy.ts';
import type { StageId } from './stages.ts';

export type { CardId };

export interface Pos { q: number; r: number }
export type Seat = number;
export type GameMode = 'duel' | 'ffa' | 'team';
export type UnitKind = 'guard' | 'heavy';
export type BuildKind = 'base' | 'tower' | 'factory' | 'c2' | 'tarpit' | 'timebomb' | 'hexbomb' | 'balancer' | 'lockout' | 'ransomware';
export type BombKind = 'timebomb' | 'hexbomb';
export type FoeKind = 'rat' | 'nest';

export type Intent =
  | { type: 'attack'; q: number; r: number; dmg: number }
  | { type: 'move'; q: number; r: number }
  | { type: 'rest' }
  | { type: 'nest'; timer: number; kind: 'rat'; target: Seat; tile: Pos | null };

export interface Piece extends Pos {
  id: number;
  owner: Seat | null;
  kind: UnitKind | BuildKind | FoeKind;
  hp: number;
  maxHp: number;
  moves?: number;
  lv?: number;
  kills?: number;
  chain?: number;
  again?: number;
  throttled?: true;
  stuck?: true;
  sick?: boolean;
  fresh?: true;
  auto?: true;
  spawn?: number;
  near?: number[];
  off?: number;
  card?: HandCard;
  taken?: true;
  safe?: Seat;
  dashed?: true;
  intent?: Intent | null;
  target?: Seat;
  timer?: number;
  spawnIdx?: number;
  firstTarget?: Seat;
}
export interface Unit extends Piece { owner: Seat; kind: UnitKind; moves: number }
export interface Build extends Piece { owner: Seat; kind: BuildKind }
export interface Foe extends Piece { owner: Seat | null; kind: FoeKind; intent: Intent | null }

export interface HandCard { uid: number; id: CardId }
export interface Player {
  energy: number;
  nextEnergy?: number;
  hand: HandCard[];
  drawPile: HandCard[];
  discard: HandCard[];
  exhausted: HandCard[];
  summons?: number;
  nests?: number;
  free?: true;
  cap?: 1;
  drawCount?: number;
  handCount?: number;
}
export interface LogEntry { by: Seat | null; text: string; card?: CardId; n?: number; cpu?: number; walk?: true }
export interface Fx {
  n: number;
  from: Pos | null;
  to: Pos;
  id: number;
  kind: Piece['kind'];
  owner: Seat | null;
  dmg: number;
  before: number;
  hp: number;
  maxHp: number;
  killed: boolean;
  blocked?: number;
  capped?: number;
  auto?: true;
  bomb?: { id: number; hp: number; maxHp: number };
  card?: FxCard;
  by?: Seat | null;
  walk?: true;
  turn?: number;
  hero?: Pos & { id: number; lv: number; kills: number; chain: number; up?: true; again?: true; throttled?: true };
}
export type FxCard = 'zeroday' | 'ddos' | 'pierce' | 'kill' | 'bluescreen' | 'forkbomb' | 'ids' | 'idsNear' | 'auto' | 'aura' | 'step' | 'intrude' | 'boom' | 'ransomware' | 'backlash' | BombKind;
export type EndReason = 'base_destroyed' | 'resign' | 'turn_limit' | 'abandoned' | 'restart';
export interface Result {
  winner: Seat | null; reason: EndReason; turn: number;
  lost?: Seat; by?: Seat | null;
  ranks?: (number | null)[];
}
export interface Fallen { seat: Seat; turn: number; by: Seat | null; base: Build }

export interface Game {
  v: number;
  seed?: number;
  rng?: number;
  uid: number;
  turn: number;
  cur: Seat;
  first: Seat;
  terrain: Record<string, '#' | '$'>;
  rigs: Record<string, Seat>;
  players: Player[];
  units: Unit[];
  builds: Build[];
  foes: Foe[];
  logs: LogEntry[];
  fx: Fx[];
  fxN: number;
  cardLogN?: number;
  stage?: StageId;
  turnLimit?: number | null;
  mode?: GameMode;
  radius?: number;
  survival?: true;
  energyMode?: Exclude<EnergyMode, 'std'>;
  noWorms?: true;
  noNests?: true;
  fallen?: Fallen[];
  resigned?: Seat[];
  reverse?: boolean;
  limitHp?: number[][];
  respawns?: { q: number; r: number; timer: number }[];
  rules?: number;
  ruleChanged?: true;
  ending?: true;
  result: Result | null;
  you?: Seat;
}
export type View = Game & { you: Seat };

export type Action =
  | { type: 'play'; card: number; targets: Pos[]; cpu?: number }
  | { type: 'move'; from: Pos; to: Pos }
  | { type: 'summon'; to: Pos }
  | { type: 'end'; discard?: number[] }
  | { type: 'resign' };
export interface ActionResult { ok: boolean; error?: string }

export type Step = ((S: Game, s: Seat, a: Pos[]) => Pos[]) & { actor?: boolean; foe?: (S: Pick<Game, 'rules'>) => number };
export interface CardDef {
  name: string;
  en: string;
  cost: number;
  costUntil?: { rules: number; cpu: number };
  anyCpu?: (S: Game, s: Seat, a: Pos[]) => number;
  type: string;
  text: string;
  textOf?: (R: EnergyRule) => string;
  exhaust?: boolean;
  cpuOnly?: boolean;
  steps: Step[];
  play: (S: Game, s: Seat, a: Pos[], c: HandCard, n: number) => void;
}
export interface UnitDef { name: string; hp: number; leveled?: boolean; immobile?: boolean; single?: boolean; desc: string }
export interface BuildDef { name: string; hp?: number; hpUntil?: { rules: number; hp: number }; summon?: boolean; aura?: number; watch?: boolean; single?: boolean; makes?: boolean; worms?: boolean; stops?: boolean; blasts?: { turns: number; dmg: number; range: number | 'lines' }; boosts?: boolean; caps?: boolean; drains?: number; desc: string }
export interface FoeDef { name: string; hp: number; atk?: number; range?: number; nest?: boolean; desc: string }
