import type { Action, Build, CardId, Game, GameOpts, Piece, Seat, StageId, View } from '../../src/engine.ts';
import type { CpuLevel } from '../../src/cpu.ts';
import { swapCard } from './check.ts';
import type { CpuModule } from './patch.ts';
import { coreGap, countBombs, countPits, countRansoms, countStall, countSwaps, countThrottle, harmless } from './play-counts.ts';
import type { BombGame, Counter, PitLog, PressLog, RansomLog, StallGame, SwapLog, ThrottleLog } from './play-counts.ts';
import { watchGame } from './scenes.ts';
import type { SceneGame } from './scenes.ts';
import type { SimMove } from './sim.ts';
import type { EngineModule } from './stats.ts';
import { finishTurn, heroOf, MAX_ACTIONS_PER_TURN, MAX_FAILS } from './turn.ts';
import { unhide } from './unhide.ts';

type Play = Extract<Action, { type: 'play' }>;
export interface Hooks { skip: ((S: Game, me: Seat, a: Action) => boolean) | null; dread: ((S: Game, me: Seat) => Piece[]) | null }
export type HookedCpu = CpuModule & { HOOKS: Hooks; lessCpu: NonNullable<Parameters<CpuModule['candidates']>[2]> };
export const HOOKS_RULE = 'hooks';

interface Look { E: EngineModule; S: Game; s: Seat; n: number }
interface Choice extends Look { cpu: CpuModule; plays: Play[] }
interface Style {
  desc: string; n?: number; foe?: true; fits?: (E: EngineModule, id: CardId) => boolean;
  when?: (x: Look & { a: Play }) => boolean; first?: (x: Choice) => Play | null; last?: (x: Choice) => Play | null; hide?: true; drop?: true;
  fear?: (x: Look & { e: Piece }) => boolean; blind?: true;
}
export const STYLES: Record<string, Style> = {
  cant: { desc: '使えない（引いたら手番の終わりに捨てる）', hide: true, drop: true },
  must: { desc: '手番を終える前に使えるなら、必ず使う（使った後の点数が一番高い使い方）', last: (x) => best(x, scoreAfter) },
  read: { desc: `手番を終える前に、使い方ごとにこの先の{n}手番（両方の席を合わせて。0 なら、次の相手の手番か、爆発するまで）を打たせてみて、使わないより良ければ、一番良い使い方をする`, n: 0, hide: true, last: (x) => best(x, scoreAhead, scoreAhead(x, null) + READ_GAIN) },
  core: { desc: '敵のコアサーバーに爆発が届くマスにだけ置き、届くなら必ず、一番遠い（敵に囲まれにくい）マスに置く', fits: (E, id) => E.isBlast(id), hide: true, first: (x) => best(x, blastGap) },
  lv: { desc: '相手のランナーが Lv{n} 以上のときだけ使う', n: 3, when: (x) => foeLv(x) >= x.n },
  low: { desc: '自分のランナーが Lv{n} 以下のときだけ使う', n: 1, when: (x) => heroLv(x, x.s) <= x.n },
  foes: { desc: '敵を{n}つ以上巻き込むときだけ使う', n: 3, when: (x) => foesHit(x) >= x.n },
  cpu: { desc: 'CPU が {n} 以上あるときだけ使う', n: 5, when: (x) => x.S.players[x.s].energy >= x.n },
  blind: { desc: '相手のカードが盤に残したもの（印・設備）の働きに気づかない', foe: true, fits: (_E, id) => id in BLIND, blind: true },
  far: { desc: '相手が持っている間は、相手のランナーの{n}マス以内にいる自分のランナーを、次の手番に倒されるとみて離れる', n: 4, foe: true, fear: ({ E, S, s, n, e }) => E.canSteer(e) && foeHeroes(E, S, s).some((u) => E.hd(u, e) <= n) },
};
const BLIND: Partial<Record<CardId, { see?: (V: View, E: EngineModule) => void; during?: typeof harmless }>> = {
  throttle: { see: (V) => { V.units = V.units.map(({ throttled: _t, ...u }) => u); } },
  tarpit: { during: harmless },
  ...Object.fromEntries(['timebomb', 'hexbomb'].map((id) => [id, { see: (V: View, E: EngineModule) => { V.builds = V.builds.map((b) => (E.isBlast(b.kind) && b.owner !== V.you ? { ...b, spawn: 99 } : b)); } }])),
};


const READ_GAIN = 1;
const foeHeroes = (E: EngineModule, S: Game, s: Seat) => S.units.filter((u) => E.canSteer(u) && E.isEnemy(S, s, u.owner));
const heroLv = ({ E, S }: Pick<Look, 'E' | 'S'>, s: Seat): number => { const u = heroOf(E, S, s); return u ? E.unitLv(u) : 0; };
function foeLv({ E, S, s, a }: Pick<Look, 'E' | 'S' | 's'> & { a: Play }): number {
  const all = foeHeroes(E, S, s), aimed = all.filter((u) => a.targets.some((t) => E.same(t, u)));
  return Math.max(0, ...(aimed.length ? aimed : all).map(E.unitLv));
}
const piecesOf = (S: Game): Piece[] => [...S.units, ...S.builds, ...S.foes];
function toll(E: EngineModule, A: Piece[], B: Game, s: Seat) {
  const now = new Map(piecesOf(B).map((e) => [e.id, e.hp])), foes = A.filter((e) => E.isEnemy(B, s, e.owner)), gone = (e: Piece) => !now.has(e.id) || now.get(e.id)! <= 0;
  return { hit: foes.filter((e) => gone(e) || now.get(e.id)! < e.hp).length, down: foes.filter(gone).length, lost: A.filter((e) => e.owner === s && gone(e)).length };
}
function tryPlay(E: EngineModule, S: Game, s: Seat, a: Play): Game | null {
  const T = E.copyGame(S);
  return E.applyAction(T, s, a).ok ? T : null;
}
function foesHit({ E, S, s, a }: Look & { a: Play }): number {
  const T = tryPlay(E, S, s, a);
  return T ? toll(E, piecesOf(S), T, s).hit : 0;
}
function best(x: Choice, value: (x: Choice, a: Play) => number, floor = -Infinity): Play | null {
  let top = floor, out: Play | null = null;
  for (const a of x.plays) { const v = value(x, a); if (v > top) { out = a; top = v; } }
  return out;
}
const scoreAfter = ({ E, cpu, S, s }: Choice, a: Play): number => { const T = tryPlay(E, S, s, a); return T ? cpu.evaluate(T, s) : -Infinity; };
function blastGap({ E, S, s }: Choice, a: Play): number {
  const d = coreGap(E, S, s, S.players[s].hand.find((c) => c.uid === a.card)!.id as Build['kind'], a.targets[0]);
  return d < Infinity ? d : -Infinity;
}
function scoreAhead({ E, cpu, S, s, n, plays }: Choice, a: Play | null): number {
  const T = E.copyGame(S), ids = S.players[s].hand.filter((c) => plays.some((p) => p.card === c.uid)).map((c) => c.id);
  for (const p of T.players) p.drawPile.reverse();
  if (a && !E.applyAction(T, s, a).ok) return -Infinity;
  E.applyAction(T, s, { type: 'end' });
  const turns = n || Math.max(1, ...ids.map((id) => 2 * (E.BUILD[id]?.blasts?.turns ?? 1) - 1));
  for (let i = 0; i < turns && !T.result; i++) finishTurn(E, cpu, T, T.cur);
  return cpu.evaluate(T, s);
}
const playsOf = (cpu: HookedCpu, S: Game, s: Seat, ids: readonly CardId[]): Play[] => cpu.candidates(S, s, cpu.lessCpu).filter((a) => a.type === 'play').filter((a) => ids.includes(S.players[s].hand.find((c) => c.uid === a.card)!.id));


export interface PlaySide { cards: CardId[]; hows: { key: string; n: number }[] }
const PLAIN = 'plain';
function parseSide(E: EngineModule, text: string): PlaySide {
  const [deck, ...hows] = text.split('@'), cards = deck === PLAIN ? [] : deck.split('+') as CardId[], bad = cards.find((c) => !E.DECK_CHOICES.includes(c));
  if (bad !== undefined) throw new Error(`「${text}」の「${bad}」は、山札に入れられるカードではありません。${PLAIN} か、${E.DECK_CHOICES.join('・')} を + でつなぎます`);
  return { cards, hows: hows.map((how) => {
    const [, key, n] = /^([a-z]+)(\d*)$/.exec(how) ?? [], style = key && Object.hasOwn(STYLES, key) ? STYLES[key] : undefined;
    if (!style || (n && style.n === undefined)) throw new Error(`「${text}」の「@${how}」は、打ち方にありません。${Object.entries(STYLES).map(([k, x]) => `@${k}${x.n === undefined ? '' : '[数]'}`).join('・')} のどれかです`);
    return { key, n: n ? Number(n) : style.n ?? 0 };
  }) };
}
const DECIDES = ['first', 'last', 'hide', 'drop'] as const;
export function parseRow(E: EngineModule, text: string): [PlaySide, PlaySide] {
  const sides = text.split(':').map((x) => parseSide(E, x));
  if (sides.length !== 2) throw new Error(`「${text}」は読めません。--rows は 測る側:相手 を , でつなぎます`);
  sides.forEach(({ hows, cards }, k) => {
    const own = hows.filter(({ key }) => DECIDES.some((d) => STYLES[key][d]));
    if (own.length > 1) throw new Error(`「${text}」の ${own.map((h) => `@${h.key}`).join(' と ')} は、どちらも、いつ使うかを自分で決めるので、重ねられません`);
    hows.forEach(({ key }) => {
      const on = STYLES[key].foe ? sides[1 - k].cards : cards;
      if (!on.length) throw new Error(`「${text}」の @${key} は、${STYLES[key].foe ? '相手' : 'その席'}が測るカードを入れていないので、何も変わりません`);
      const bad = on.find((id) => STYLES[key].fits?.(E, id) === false);
      if (bad) throw new Error(`「${text}」の @${key} は、${bad} では働きません（scripts/balance/play-styles.ts の STYLES と BLIND）`);
    });
  });
  return sides as [PlaySide, PlaySide];
}
export const addedOf = (E: EngineModule, { cards }: PlaySide): CardId[] => cards.filter((id) => !E.DECK.includes(id));
export function playDecks(E: EngineModule, i: number, mark: Seat, sides: [PlaySide, PlaySide]): CardId[][] {
  const deck = (side: PlaySide) => {
    const slots = E.DECK.map((_, k) => k).filter((k) => !side.cards.includes(E.DECK[k])), n = slots.length, k = Math.floor(i / 2);
    return addedOf(E, side).reduce((d, id, c) => swapCard(d, slots[(k + c * (1 + (Math.floor(k / n) % (n - 1)))) % n], id), [...E.DECK]);
  };
  const [a, b] = sides.map(deck);
  return mark === 0 ? [a, b] : [b, a];
}


export interface PlayTask { stage: StageId; seed: number; mark: Seat; level: CpuLevel; sides: [PlaySide, PlaySide]; decks: CardId[][] }
export interface UseLog { id: CardId; foe: number; mine: number; cpu: number; hit: number; down: number; lost: number }
export interface SeatLog { drawn: number; uses: UseLog[]; held: number; near: number }
export interface PlayGame { score: number; turns: number; limit: boolean; seats: [SeatLog, SeatLog]; stall: StallGame; scene?: SceneGame; throttle?: ThrottleLog[]; pits?: PitLog[]; bombs?: BombGame; ransoms?: RansomLog[]; press?: PressLog[]; swaps?: SwapLog[] }
export const NEAR = 4;

export const isEven = ([a, b]: [PlaySide, PlaySide]): boolean => JSON.stringify(a) === JSON.stringify(b);
export const drops = ({ hows }: PlaySide): boolean => hows.some((h) => STYLES[h.key].drop);

export function plannerOf(E: EngineModule, cpu: HookedCpu, side: PlaySide, foe: PlaySide, level: CpuLevel) {
  const hows = side.hows.map(({ key, n }) => ({ ...STYLES[key], n })), hide = hows.some((h) => h.hide), whens = hows.filter((h) => h.when), fears = hows.filter((h) => h.fear), blinds = hows.some((h) => h.blind) ? foe.cards.map((id) => BLIND[id]!) : [];
  const allowed = (S: Game, s: Seat, a: Play) => whens.every((h) => h.when!({ E, S, s, n: h.n, a }));
  const decide = (k: 'first' | 'last', S: Game, s: Seat): Play | null => {
    const how = hows.find((h) => h[k]), plays = how ? playsOf(cpu, S, s, side.cards).filter((a) => allowed(S, s, a)) : [];
    return how && plays.length ? how[k]!({ E, cpu, S, s, n: how.n, plays }) : null;
  };
  const think = (S: Game, s: Seat, failed: Set<string>): Action | null => {
    const V = E.viewFor(S, s), hand = V.players[s].hand;
    if (hide) V.players[s].hand = hand.filter((c) => !side.cards.includes(c.id));
    for (const b of blinds) b.see?.(V, E);
    const holds = S.players.some((p, x) => E.isEnemy(S, s, x) && p.hand.some((c) => foe.cards.includes(c.id)));
    if (whens.length) cpu.HOOKS.skip = (T, me, a) => a.type === 'play' && side.cards.includes(T.players[me].hand.find((c) => c.uid === a.card)!.id) && !allowed(T, me, a);
    if (fears.length && holds) cpu.HOOKS.dread = (T, me) => piecesOf(T).filter((e) => e.owner === me && e.kind !== 'base' && fears.some((h) => h.fear!({ E, S: T, s: me, n: h.n, e })));
    try {
      const a = blinds.reduce((f, b) => (b.during ? () => b.during!(E, f) : f), () => cpu.chooseAction(V, failed, level))();
      return a && !drops(side) ? unhide(S, V, a) : a;
    } finally { cpu.HOOKS.skip = cpu.HOOKS.dread = null; }
  };
  return { decide, think, cards: side.cards, drop: drops(side) };
}

export function playStyles(E: EngineModule, cpu: HookedCpu, t: PlayTask): PlayGame {
  const opts: GameOpts = { stage: t.stage, decks: t.decks }, S = E.createGame(t.seed, opts), moves: SimMove[] = [], sideOf = (s: Seat) => (s === t.mark ? 0 : 1);
  const planners = ([0, 1] as const).map((k) => plannerOf(E, cpu, t.sides[k], t.sides[1 - k], t.level)), cards = t.sides.flatMap((x) => x.cards), watched = { E, cpu, S, mark: t.mark };
  const seats = [0, 1].map((): SeatLog => ({ drawn: 0, uses: [], held: 0, near: 0 })) as PlayGame['seats'], out: PlayGame = { score: 0, turns: 0, limit: false, seats, stall: { turns: 0, noCard: 0, nothing: 0, left: 0, longest: 0 } };
  const counters: Counter[] = [countStall(watched, out.stall)];
  if (cards.includes('throttle')) counters.push(countThrottle(watched, out.throttle = []));
  if (cards.includes('tarpit')) counters.push(countPits(watched, out.pits = []));
  if (cards.some(E.isBlast)) counters.push(countBombs(watched, out.bombs = { bombs: [], gaps: [] }));
  if (cards.includes('ransomware')) counters.push(countRansoms(watched, out.ransoms = [], out.press = []));
  if (cards.includes('swap')) counters.push(countSwaps(watched, out.swaps = []));
  const mineIn = (s: Seat) => S.players[s].hand.filter((c) => planners[sideOf(s)].cards.includes(c.id)).map((c) => c.uid), hands = [new Set<number>(), new Set<number>()];
  const draw = () => hands.forEach((was, s) => { const now = mineIn(s); seats[sideOf(s)].drawn += now.filter((x) => !was.has(x)).length; hands[s] = new Set(now); });
  draw();
  while (!S.result) {
    const seat = S.cur, turn = S.turn, { decide, think, drop, cards: own } = planners[sideOf(seat)], log = seats[sideOf(seat)];
    out.turns++;
    for (const c of counters) c.turn(seat);
    if (hands[seat].size) {
      const a = heroOf(E, S, seat);
      log.held++;
      if (a && foeHeroes(E, S, seat).some((u) => E.hd(a, u) <= NEAR)) log.near++;
    }
    for (let i = 0, failed = new Set<string>(); !S.result && S.turn === turn; i++) {
      const over = i >= MAX_ACTIONS_PER_TURN;
      let a: Action = over || failed.size >= MAX_FAILS ? { type: 'end' } : (failed.size ? null : decide('first', S, seat)) ?? think(S, seat, failed) ?? { type: 'end' };
      if (a.type === 'end' && !over) a = decide('last', S, seat) ?? a;
      const play = a.type === 'play' ? a : null, id = S.players[seat].hand.find((c) => c.uid === play?.card)?.id, hero = heroOf(E, S, seat), before = hero && { ...hero }, done = counters.map((c) => c.act(seat, a));
      const use = play && id && own.includes(id) ? { id, foe: foeLv({ E, S, s: seat, a: play }), mine: heroLv({ E, S }, seat), cpu: S.players[seat].energy, was: piecesOf(S).map((e) => ({ ...e })) } : null;
      if (a.type === 'end' && drop) {
        const p = S.players[seat];
        p.discard.push(...p.hand.filter((c) => own.includes(c.id)));
        p.hand = p.hand.filter((c) => !own.includes(c.id));
      }
      if (!E.applyAction(S, seat, a).ok) {
        if (a.type === 'end') throw new Error(`種 ${t.seed}: 手番を終えられませんでした`);
        failed.add(JSON.stringify(a));
        continue;
      }
      moves.push({ seat, action: a });
      const after = S.units.find((u) => u.id === before?.id);
      for (const f of done) f(before, after);
      if (use) { const { was, ...u } = use; log.uses.push({ ...u, cpu: u.cpu - S.players[seat].energy, ...toll(E, was, S, seat) }); }
      draw();
    }
    for (const c of counters) c.end?.(seat);
  }
  const wins = E.winnersOf(S, S.result);
  for (const x of out.ransoms ?? []) x.won = wins.length ? Number(wins.includes(x.side ? 1 - t.mark : t.mark)) : 0.5;
  return {
    ...out, score: wins.length ? Number(wins.includes(t.mark)) : 0.5, limit: S.result.reason === 'turn_limit',
    ...(isEven(t.sides) && !t.sides.some(drops) ? { scene: watchGame(E, t.seed, opts, moves, `${E.STAGES[t.stage].name} 種${t.seed}`) } : {}),
  };
}
