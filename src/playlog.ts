import type * as Engine from './engine.ts';
import type { Action, Fx, Game, GameOpts, Result, Seat, StageId } from './engine.ts';
import type { Device } from './device.ts';
import type { Player } from './player.ts';
import { speedColumn } from './seat-ui.ts';
import type { SeatUi } from './seat-ui.ts';

export type EngineModule = typeof Engine;

export interface Hit { src: string; by: Seat | null; target: string; owner: Seat | null; dmg: number; killed: boolean; fromFull: boolean }
export interface GameRecord {
  id?: number;
  mode?: string;
  cpuSeat?: Seat | null;
  seed: number | undefined;
  first: Seat;
  winner: Seat | null;
  reason: string;
  turns: number;
  coreHp: number[];
  coreMax?: number;
  plays: { seat: Seat; card: string; cpu?: number }[];
  hits: Hit[];
}

export const SRC = { ids: 'IPS（自動）', core: 'コアサーバー（手番の終わり）', lv2: 'Lv2 セキュリティbot（手番の終わり）', step: 'セキュリティbot（動いたとき）', intrude: '取り付いたセキュリティbot（侵入）', auto: 'ボットファクトリーのbot（自動）', worm: 'ワーム', c2: 'C2サーバーのワーム', timebomb: 'タイムボムの爆発', hexbomb: 'ヘックスボムの爆発', ransomware: 'ランサムウェア', backlash: 'ランナーが倒れた反動', unknown: '不明' };

const tkey = (p: { q: number; r: number }) => p.q + ',' + p.r;

function pieceMap(S: Game) {
  const m = new Map<string, { kind: string; owner: Seat | null; unit: boolean }>();
  for (const f of S.foes) m.set(tkey(f), { kind: f.kind, owner: f.owner, unit: false });
  for (const b of S.builds) m.set(tkey(b), { kind: b.kind, owner: b.owner, unit: false });
  for (const u of S.units) m.set(tkey(u), { kind: u.kind, owner: u.owner, unit: true });
  return m;
}

export function recorder(E: EngineModule, S: Game, meta: Pick<GameRecord, 'id' | 'mode' | 'cpuSeat'> = {}) {
  const plays: GameRecord['plays'] = [], hits: Hit[] = [];
  return {
    step(seat: Seat, action: Action, opts: { timeout?: boolean } = {}) {
      const lv = new Map(S.units.map((u) => [u.id, E.unitLv(u)]));
      const full = new Set([...S.units, ...S.builds, ...S.foes].filter((e) => e.hp >= e.maxHp).map((e) => e.id));
      const before = pieceMap(S);
      const fxN0 = S.fxN ?? 0;
      const card = action?.type === 'play' ? S.players[seat]?.hand.find((h) => h.uid === action.card)?.id : null;
      const r = E.applyAction(S, seat, action, opts);
      if (!r.ok) return r;
      if (card) {
        const cpu = S.logs.findLast((l) => l.card)?.cpu;
        plays.push({ seat, card, ...(cpu === undefined ? {} : { cpu }) });
      }
      const after = pieceMap(S);
      for (const fx of (S.fx || []).filter((f) => f.n > fxN0 && !(E.isBlast(f.card) && !f.from))) {
        const p = fx.from && (after.get(tkey(fx.from)) || before.get(tkey(fx.from)));
        let src = SRC.unknown, by = p ? p.owner : null;
        if (fx.card === 'boom') { src = SRC.auto; by = fx.by ?? null; }
        else if (fx.card === 'step') { src = SRC.step; by = fx.by ?? null; }
        else if (E.isBlast(fx.card)) { src = SRC[fx.card]; by = fx.by ?? null; }
        else if (fx.card === 'ransomware') { src = SRC.ransomware; by = fx.by ?? null; }
        else if (fx.card === 'backlash') { src = SRC.backlash; by = fx.by ?? null; }
        else if (p?.kind === 'tower') src = SRC.ids;
        else if (card) { src = 'card:' + card; by = seat; }
        else if (p) {
          if (p.kind === 'base') src = SRC.core;
          else if (p.kind === 'rat') src = p.owner === null ? SRC.worm : SRC.c2;
          else if (p.unit) src = fx.card === 'intrude' ? SRC.intrude : SRC.lv2;
        }
        hits.push({ src, by, target: targetLabel(fx, lv), owner: fx.owner, dmg: fx.before - fx.hp, killed: fx.killed || (fx.kind === 'base' && fx.hp <= 0), fromFull: full.has(fx.id) });
      }
      return r;
    },
    game(): GameRecord {
      const res: { winner: Seat | null; reason: string; turn: number } = S.result || { winner: null, reason: 'unfinished', turn: S.turn };
      return { ...meta, seed: S.seed, first: S.first, winner: res.winner, reason: res.reason, turns: res.turn, coreHp: S.players.map((_, s) => E.baseOf(S, s).hp), coreMax: E.coreHpOf(S), plays, hits };
    },
  };
}

function targetLabel(fx: Fx, lv: Map<number, number>) {
  switch (fx.kind) {
    case 'guard': return `セキュリティbot Lv${lv.get(fx.id) ?? 1}`;
    case 'heavy': return 'ファイアウォールbot';
    case 'tower': return 'IPS';
    case 'factory': return 'ボットファクトリー';
    case 'c2': return 'C2サーバー';
    case 'tarpit': return 'ターピット';
    case 'timebomb': return 'タイムボム';
    case 'hexbomb': return 'ヘックスボム';
    case 'balancer': return 'ロードバランサー';
    case 'lockout': return 'アカウントロック';
    case 'ransomware': return 'ランサムウェア';
    case 'rat': return 'ワーム';
    case 'nest': return 'ボットネット';
    case 'base': return 'コアサーバー';
    default: return fx.kind;
  }
}

export interface Move { seat: Seat; action: Action; at: string; timeout?: boolean }

export function summarizeGame(E: EngineModule, seed: number, opts: GameOpts, moves: Move[], result: Result): GameRecord {
  const S = E.createGame(seed, opts);
  const rec = recorder(E, S);
  for (const m of moves) rec.step(m.seat, m.action, m.timeout ? { timeout: true } : {});
  const g = rec.game();
  return { ...g, winner: result.winner, reason: result.reason, turns: result.turn };
}

export interface RowInput {
  roomId: string;
  game: Game;
  opts: GameOpts;
  moves: Move[];
  startedAt: string | null;
  endedAt: string;
  mode: 'pvp' | 'cpu';
  cpuSeat: Seat | null;
  cpuSeats?: Seat[];
  cpuVersion: string | null;
  cpuLevel: string | null;
  turnTime: number | null;
  stage: StageId;
  stageRandom?: boolean;
  codeVersion: string | null;
  quit: { seat: Seat; turn: number } | null;
  quits?: { seat: Seat; turn: number }[];
  takeover?: number[];
  tutorial: { step: number; skipped: boolean } | null;
  test: boolean;
  devices: (Device | null)[];
  players: (Player | null)[];
  ui: (SeatUi | null)[];
  ai?: (string | null)[];
}

export function deckColumn(E: EngineModule, deck: readonly Engine.CardId[] | null | undefined): string | null {
  return deck ? JSON.stringify(E.sortDeck(deck)) : null;
}

export type Row = Record<string, string | number | null>;

export function buildRow(E: EngineModule, x: RowInput): { game: Row; seats: Row[] } {
  const S = x.game, res = S.result!;
  const summary = S.ruleChanged ? null : summarizeGame(E, S.seed!, x.opts, x.moves, res);
  const game: Row = {
    room_id: x.roomId,
    started_at: x.startedAt, ended_at: x.endedAt,
    winner: res.winner, end_reason: res.reason, turns: res.turn,
    seed: S.seed!, moves: JSON.stringify(x.moves),
    mode: x.mode, cpu_version: x.cpuVersion, cpu_level: x.cpuLevel, turn_time: x.turnTime,
    stage: x.stage, stage_random: x.stageRandom ? 1 : 0, turn_limit: E.turnLimitOf(S), core_hp_max: E.coreHpOf(S),
    code_version: x.codeVersion, rule_version: S.ruleChanged ? null : S.rules ?? E.RULE_VERSION,
    first: S.first,
    summary: summary && JSON.stringify(summary),
    tutorial: x.tutorial ? 1 : 0, tutorial_step: x.tutorial?.step ?? null, tutorial_skipped: x.tutorial ? (x.tutorial.skipped ? 1 : 0) : null,
    test: x.test ? 1 : 0,
    game_mode: S.mode ?? null, survival: S.survival ? 1 : 0, energy_mode: S.energyMode ?? null, nest_worms: E.nestWorms(S) ? 1 : 0, botnet: E.botnetOf(S) === 'off' ? 0 : 1,
  };
  const cpuSeats = x.cpuSeats ?? (x.cpuSeat === null ? [] : [x.cpuSeat]);
  const quits = x.quits ?? (x.quit ? [x.quit] : []);
  const ranks = S.survival ? E.ranksOf(S) : null;
  const seats = S.players.map((_, s): Row => {
    const d = x.devices[s] ?? null;
    const p = x.players[s] ?? null;
    const u = x.ui[s] ?? null;
    const flag = (b: boolean | undefined) => (u ? (b ? 1 : 0) : null);
    return {
      seat: s, cpu: cpuSeats.includes(s) ? 1 : 0, core_hp: E.baseOf(S, s)?.hp ?? null, quit_turn: quits.find((q) => q.seat === s)?.turn ?? null,
      place: ranks?.[s] ?? null, out_turn: S.fallen?.find((f) => f.seat === s)?.turn ?? null,
      name: p?.name ?? null, player: p?.id ?? null,
      device: d?.kind ?? null, input: d?.input ?? null, width: d?.width ?? null,
      speed: speedColumn(u?.speed ?? null), speed_changed: flag(u?.speedChanged), view: u?.view ?? null, view_changed: flag(u?.viewChanged),
      reconnects: u?.reconnects ?? null, rules: flag(u?.rules),
      ai: x.ai?.[s] ? 1 : 0, ai_model: x.ai?.[s] ?? null,
      deck: deckColumn(E, x.opts.decks?.[s]),
      dopa: x.opts.freeSeats?.includes(s) ? 1 : x.opts.capSeats?.includes(s) ? 2 : 0,
      takeover_turns: x.takeover && !cpuSeats.includes(s) ? x.takeover[s] ?? 0 : null,
    };
  });
  return { game, seats };
}
