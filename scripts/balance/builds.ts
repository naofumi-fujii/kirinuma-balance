import type { Build, BuildDef, BuildKind, Fx, Game, Piece, Pos, Seat } from '../../src/engine.ts';
import type { EngineModule } from './stats.ts';

export interface BuildLog { id: number; kind: BuildKind; by: Seat; turn: number; worked: boolean; end: 'left' | 'stolen' | 'killed' | 'broken' | 'spent'; endTurn: number | null }

interface Step { E: EngineModule; S: Game; id: number; at: Pos; owner: Seat; fx: Fx[]; born: Piece[]; moved: Piece[]; began: boolean }
const bornNear = (x: Step, auto: boolean) => x.born.some((p) => p.owner === x.owner && !!p.auto === auto && x.E.hd(p, x.at) === 1);
const boostedBy = (x: Step, at: Pos) => x.E.boostersOf(x.S, { owner: x.owner, q: at.q, r: at.r } as Build).some((b) => b.id === x.id);
export const WORKS = {
  watch: (x) => x.fx.some((f) => (f.card === 'ids' || f.card === 'idsNear') && !!f.from && x.E.same(f.from, x.at)),
  makes: (x) => bornNear(x, true),
  worms: (x) => bornNear(x, false),
  stops: (x) => x.moved.some((p) => (!!p.stuck || !!x.E.FOE[p.kind]) && !x.E.allied(x.S, x.owner, p.owner) && x.E.hd(p, x.at) === 1),
  blasts: (x) => x.fx.some((f) => f.id === x.id && x.E.isBlast(f.card) && !f.from),
  drains: (x) => x.fx.some((f) => f.card === 'ransomware' && !!f.from && x.E.same(f.from, x.at)),
  caps: (x) => x.fx.some((f) => !!f.capped && f.owner === x.owner && x.E.hd(f.to, x.at) <= 1),
  boosts: (x) => x.began && x.S.builds.some((b) => b.id === x.id && b.owner === x.owner) && (x.S.builds.some((b) => b.owner === x.owner && b.spawn !== undefined && boostedBy(x, b)) || x.fx.some((f) => x.E.isBlast(f.card) && !f.from && f.owner === x.owner && boostedBy(x, f.to))),
} satisfies Partial<Record<keyof BuildDef, (x: Step) => boolean>>;
export const worksOf = (def: BuildDef) => (Object.keys(WORKS) as (keyof typeof WORKS)[]).filter((k) => def[k]);

export const idleLoss = (b: BuildLog) => !b.worked && b.end !== 'left';

export function buildWatch(E: EngineModule, S: Game) {
  const logs: BuildLog[] = [], open = new Map<number, BuildLog>();
  const add = (b: Build, turn: number) => { const log: BuildLog = { id: b.id, kind: b.kind, by: b.owner, turn, worked: false, end: 'left', endTurn: null }; logs.push(log); open.set(b.id, log); };
  const builds = () => S.builds.filter((b) => b.kind !== 'base'), pieces = (): Piece[] => [...S.units, ...S.foes];
  return {
    logs,
    around<T>(play: () => T): T {
      const turn = S.turn, fxN = S.fxN, was = builds().map((b) => ({ id: b.id, q: b.q, r: b.r })), before = new Map(pieces().map((p) => [p.id, { q: p.q, r: p.r }]));
      const out = play(), fx = S.fx.filter((f) => f.n > fxN), now = new Map(builds().map((b) => [b.id, b]));
      const born = pieces().filter((p) => !before.has(p.id) && p.owner !== null), moved = pieces().filter((p) => before.has(p.id) && !E.same(p, before.get(p.id)!));
      for (const b of was) {
        const log = open.get(b.id)!, def = E.BUILD[log.kind];
        if (worksOf(def).some((k) => WORKS[k]({ E, S, id: b.id, at: b, owner: log.by, fx, born, moved, began: S.turn !== turn && S.cur === log.by }))) log.worked = true;
        const left = now.get(b.id);
        if (left?.owner === log.by) continue;
        open.delete(b.id);
        log.endTurn = turn;
        const last = fx.findLast((f) => f.id === b.id && f.killed);
        log.end = left ? 'stolen' : last?.card === 'timebomb' && !last.from ? 'spent' : last?.card === 'kill' ? 'killed' : 'broken';
        if (left) add(left, turn);
      }
      for (const b of now.values()) if (!open.has(b.id)) add(b, turn);
      for (const f of fx) if (f.killed && f.kind !== 'base' && E.BUILD[f.kind] && !was.some((b) => b.id === f.id)) logs.push({ id: f.id, kind: f.kind as BuildKind, by: f.owner!, turn, worked: false, end: 'broken', endTurn: turn });
      return out;
    },
  };
}
