import { P, homeOf, SEAT_MAPS, key, same, RADIUS, RADIUS_4P } from './board.ts';
import type { Botnet, TurnLimit } from './limits.ts';
import type { Pos, GameMode } from './types.ts';

export type StageId = 'standard' | 'datacenter' | 'gateway' | 'chokepoint' | 'mining' | 'outbreak' | 'ring' | 'links' | 'storage' | 'split' | 'wide' | 'vast';
export interface StageMap {
  desc: string;
  descOff?: string;
  rocks: Pos[];
  ores: Pos[];
  nests: Pos[];
  front?: Pos;
  front55?: Pos;
  old61?: { front: Pos; nests: Pos[] };
  board?: StageBoard;
  skipBalance?: true;
  turnLimit?: TurnLimit;
}
export interface StageBoard { radius: number; base: Pos; guard: Pos }
export interface StageDef {
  name: string;
  maps: Partial<Record<GameMode, StageMap>>;
}
const WIDE_4P: StageMap = {
  desc: '広さが2倍以上の網。隣との間にも、中央にも取り合う場所がある。',
  rocks: [P(-5, 3), P(-7, 6), P(-2, 6), P(-3, 5), P(-1, 3)],
  ores: [P(-3, 6), P(-2, 2), P(-4, 2), P(0, 4)],
  nests: [P(-1, 1), P(-3, 2)], front: P(-4, 5),
  board: { radius: 8, base: P(-5, 8), guard: P(-4, 7) }, skipBalance: true, turnLimit: 100,
};
const STANDARD_4P: StageMap = { desc: '遮断区画とマイニングリグが散らばった、攻めと守りのつり合った網。', rocks: [P(-3, 2), P(-1, 3)], ores: [P(-4, 4), P(-2, 1)], nests: [P(-1, 1)], front: P(-2, 3) };
export const STAGES: Record<StageId, StageDef> = {
  standard: { name: '標準ネットワーク', maps: {
    duel: { desc: '遮断区画とマイニングリグが散らばった、攻めと守りのつり合った網。', rocks: [P(-3, 2), P(1, 1), P(2, 2)], ores: [P(-3, 3), P(-4, 1), P(0, 0)], nests: [P(-2, 0)], front55: P(-1, 2) },
    ffa: STANDARD_4P, team: { ...STANDARD_4P, front: P(-2, 4), old61: { front: P(-2, 3), nests: STANDARD_4P.nests } },
  } },
  datacenter: { name: '中央データセンター', maps: {
    duel: { desc: '真ん中にマイニングリグ5つが集まり、取り合いで中央が戦場になる。ボットネットは両端。', descOff: '真ん中にマイニングリグ5つが集まり、取り合いで中央が戦場になる。', rocks: [P(-3, 2), P(2, 2)], ores: [P(0, 0), P(-1, 1), P(0, 1)], nests: [P(-3, 0)], front55: P(-3, 1) },
    ffa: { desc: '真ん中にマイニングリグ7つが集まる。取りに行くと、ほかの3人から狙われる。', rocks: [P(-1, 4), P(-1, 3)], ores: [P(0, 0), P(0, 1), P(-1, 1)], nests: [P(-3, 3)] },
  } },
  gateway: { name: '三つのゲートウェイ', maps: {
    duel: { desc: '盤の真ん中を遮断区画の壁が横切り、通れるのは3つの門だけ。どの門にもマイニングリグがある。', rocks: [P(-4, 0), P(-3, 0), P(-1, 0)], ores: [P(0, 3), P(-2, 0), P(0, 0)], nests: [P(2, 1)], front55: P(-3, 2) },
  } },
  chokepoint: { name: '一本道の回線', maps: {
    duel: { desc: '盤を壁が横切り、通れるのは真ん中の門と、両端の遠い抜け道だけ。どこを通ってもマイニングリグがあり、門の取り合いになる。', rocks: [P(-3, 0), P(-2, 0), P(-1, 0)], ores: [P(0, 3), P(-4, 0), P(0, 0)], nests: [P(2, 1)], front55: P(-1, 2) },
  } },
  mining: { name: 'マイニングファーム', maps: {
    duel: { desc: 'マイニングリグが8つ、遮断区画は2つ。CPU を貯めて大きく攻める。', rocks: [P(2, 1)], ores: [P(0, 3), P(-4, 1), P(-1, 0), P(1, 2)], nests: [P(-2, 0)], front: P(-3, 2) },
  } },
  outbreak: { name: '感染拡大ゾーン', maps: {
    duel: { desc: 'ボットネットが倍の4つ。取り合いの網。', descOff: '遮断区画もマイニングリグも4つだけの、開けた網。', rocks: [P(-3, 2), P(1, 1)], ores: [P(0, 3), P(-1, 0)], nests: [P(-2, 0), P(2, 1)], front55: P(-3, 1) },
    ffa: { desc: 'ボットネットが倍の8つ。だれが多く落とすかの取り合い。', descOff: '遮断区画が少ない、開けた網。', rocks: [P(-3, 2)], ores: [P(-4, 4), P(-2, 1)], nests: [P(-1, 1), P(-1, 3)], front: P(-2, 3) },
  } },
  ring: { name: '環状回線', maps: {
    ffa: { desc: '真ん中が壁でふさがり、外側を回って進む。左右どちらの隣と戦うか。', rocks: [P(0, 0), P(0, 1), P(-1, 1), P(0, 2), P(-1, 2), P(-2, 1), P(-2, 2)], ores: [P(-4, 4), P(0, 4), P(-4, 2)], nests: [P(-3, 2)], front: P(-4, 5), old61: { front: P(-2, 4), nests: [P(-1, 3)] } },
  } },
  links: { name: '二つの回線', maps: {
    team: { desc: '真ん中が壁で、門は左右に1つずつ。1人ずつ守るか、2人で片方を攻めるか。', rocks: [P(0, 0), P(-1, 1), P(-5, 3)], ores: [P(-4, 4), P(-3, 2)], nests: [P(-1, 2)], front55: P(-1, 3) },
  } },
  storage: { name: '共有ストレージ', maps: {
    team: { desc: 'マイニングリグは味方2人の間に集まる。どちらが CPU を取って主役になるか。', rocks: [P(-3, 2)], ores: [P(0, 4), P(-1, 3)], nests: [P(-1, 1)], front: P(-4, 4) },
  } },
  split: { name: '分断ネットワーク', maps: {
    team: { desc: '味方との間に壁があり、真ん中でだけ合流できる。助けに行くか、自分の前を攻めるか。', rocks: [P(0, 5), P(0, 4), P(0, 3), P(0, 2)], ores: [P(-4, 4), P(0, 0)], nests: [P(-1, 2)], front: P(-2, 3) },
  } },
  wide: { name: '広域ネットワーク', maps: {
    duel: {
      desc: '広さが約2倍の網。マイニングリグとボットネットを取り、軍団を育ててからぶつかる。',
      descOff: '広さが約2倍の網。マイニングリグを取り、軍団を育ててからぶつかる。',
      rocks: [P(-5, 4), P(-2, 3), P(1, 3), P(-2, 1), P(1, 1), P(-5, 0)],
      ores: [P(-1, 5), P(2, 2), P(-1, 1)],
      nests: [P(-4, 1), P(3, 1)], front: P(-1, 3),
      board: { radius: 6, base: P(-3, 6), guard: P(-3, 5) }, skipBalance: true,
    },
    ffa: WIDE_4P, team: WIDE_4P,
  } },
  vast: { name: '超広域ネットワーク', maps: {
    duel: {
      desc: 'コアサーバーの遠さは広域ネットワークと同じで、横と裏が広い網。回り込みと、離れた場所での戦いが生まれる。',
      rocks: [P(0, 2), P(-4, 0), P(-4, 4), P(2, 4), P(-6, 3), P(6, 1), P(0, 7), P(-5, 7), P(-7, 6), P(-8, 2)],
      ores: [P(-1, 5), P(5, 2), P(-1, 1)],
      nests: [P(-4, 1), P(3, 1), P(7, 0)], front: P(-1, 3),
      board: { radius: 8, base: P(-3, 6), guard: P(-3, 5) }, skipBalance: true,
    },
  } },
};
export const STAGE_IDS = Object.keys(STAGES) as StageId[];
export const DEFAULT_STAGE: StageId = 'standard';
export const stageIdsFor = (mode: GameMode) => STAGE_IDS.filter((id) => STAGES[id].maps[mode]);
export const balanceStageIdsFor = (mode: GameMode) => stageIdsFor(mode).filter((id) => !STAGES[id].maps[mode]!.skipBalance);
export function parseStage(x: unknown, mode: GameMode = 'duel'): StageId | null { return stageIdsFor(mode).find((id) => id === x) ?? null; }
export type StageChoice = StageId | 'random';
export function parseStageChoice(x: unknown, mode: GameMode = 'duel'): StageChoice | null { return x === 'random' ? 'random' : parseStage(x, mode); }
export function pickStage(mode: GameMode, r: number, prev: StageId | null = null): StageId {
  const all = stageIdsFor(mode), rest = all.filter((id) => id !== prev), ids = rest.length ? rest : all;
  return ids[Math.floor(r * ids.length)];
}
export const stageMap = (id: StageId, mode: GameMode): StageMap => STAGES[id].maps[mode] ?? STAGES[DEFAULT_STAGE].maps[mode]!;
export const stageDesc = (id: StageId, mode: GameMode, botnet: Botnet): string => { const { desc, descOff } = stageMap(id, mode); return (botnet === 'off' ? descOff : undefined) ?? desc; };
export const boardOf = (id: StageId, mode: GameMode): StageBoard => stageMap(id, mode).board ?? { radius: mode === 'duel' ? RADIUS : RADIUS_4P, ...homeOf(mode) };
export function startOf(id: StageId, mode: GameMode, rules: number): Pos {
  const { front, front55, old61 } = stageMap(id, mode), { guard } = boardOf(id, mode);
  if (rules < 55) return guard;
  return (rules === 55 ? front55 : undefined) ?? (rules <= 61 ? old61?.front : undefined) ?? front ?? guard;
}
export function nestsOf(id: StageId, mode: GameMode, rules: number): Pos[] {
  const { nests, old61 } = stageMap(id, mode);
  return (rules <= 61 ? old61?.nests : undefined) ?? nests;
}
export function stageLayout(id: StageId, mode: GameMode = 'duel') {
  const st = stageMap(id, mode), terrain: Record<string, '#' | '$'> = {}, nests: Pos[] = [], { base, radius } = boardOf(id, mode);
  for (const f of SEAT_MAPS[mode]) {
    st.rocks.forEach((p) => { terrain[key(f(p))] = '#'; });
    st.ores.forEach((p) => { terrain[key(f(p))] = '$'; });
    st.nests.forEach((p) => { if (!nests.some((n) => same(n, f(p)))) nests.push(f(p)); });
  }
  return { terrain, nests, bases: SEAT_MAPS[mode].map((f) => f(base)), radius };
}
