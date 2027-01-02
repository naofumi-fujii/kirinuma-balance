import type * as Engine from '../../src/engine.ts';
import type { EngineModule, GameRecord } from '../../src/playlog.ts';

export { recorder, SRC } from '../../src/playlog.ts';
export type { EngineModule, GameRecord, Hit } from '../../src/playlog.ts';

interface CardStat { plays: number; sides: number; score: number; playsDecided: number; playsWin: number; moreGames: number; moreWin: number }
interface DamageStat { dmg: number; core: number; coreHits: number; lethal: number; kills: Record<string, number>; fullKills: Record<string, number> }
export interface Summary {
  games: number;
  limit: number | null;
  sides: { firstWins: number; secondWins: number; draws: number };
  reasons: Record<string, number>;
  turns: { mean: number; median: number; min: number; max: number; buckets: Record<string, number> };
  turnLimit: { games: number; meanCoreHp: number | null; meanCoreGap: number | null; untouched: number; coreMax: number };
  cards: Record<string, CardStat>;
  damage: Record<string, DamageStat>;
  human?: { games: number; wins: number; draws: number };
}

export const TARGETS = ['セキュリティbot Lv1', 'セキュリティbot Lv2', 'ファイアウォールbot', 'IPS', 'マイニングリグ', 'ボットファクトリー', 'C2サーバー', 'ワーム', 'ボットネット', 'コアサーバー'];

const pct = (a: number, b: number) => (b ? ((100 * a) / b).toFixed(1) + '%' : '-');
const avg = (a: number, b: number) => (b ? (a / b).toFixed(2) : '-');

export function summarize(E: EngineModule, games: GameRecord[], limit: number | null = E.TURN_LIMIT): Summary {
  const n = games.length;
  const out = { games: n, limit } as Summary;
  let firstWins = 0, secondWins = 0, draws = 0;
  for (const g of games) {
    if (g.winner === null) draws++;
    else if (g.winner === g.first) firstWins++;
    else secondWins++;
  }
  out.sides = { firstWins, secondWins, draws };
  out.reasons = {};
  for (const g of games) out.reasons[g.reason] = (out.reasons[g.reason] || 0) + 1;
  const turns = games.map((g) => g.turns).sort((a, b) => a - b);
  out.turns = {
    mean: n ? turns.reduce((a, b) => a + b, 0) / n : 0,
    median: n ? turns[Math.floor((n - 1) / 2)] : 0,
    min: turns[0], max: turns[n - 1],
    buckets: {},
  };
  const top = limit !== null && limit < E.MAX_TURN_LIMIT ? limit : Math.max(10, Math.ceil((turns[n - 1] ?? 0) / 10) * 10);
  for (let lo = 1; lo <= top; lo += 10) out.turns.buckets[`${lo}〜${Math.min(lo + 9, top)}`] = 0;
  for (const t of turns) {
    const lo = Math.floor((Math.min(t, top) - 1) / 10) * 10 + 1;
    out.turns.buckets[`${lo}〜${Math.min(lo + 9, top)}`]++;
  }
  const lim = games.filter((g) => g.reason === 'turn_limit');
  out.turnLimit = {
    games: lim.length,
    meanCoreHp: lim.length ? lim.reduce((a, g) => a + g.coreHp[0] + g.coreHp[1], 0) / (2 * lim.length) : null,
    meanCoreGap: lim.length ? lim.reduce((a, g) => a + Math.abs(g.coreHp[0] - g.coreHp[1]), 0) / lim.length : null,
    untouched: lim.filter((g) => g.coreHp.slice(0, 2).every((hp) => hp === (g.coreMax ?? E.LEGACY_CORE_HP))).length,
    coreMax: Math.max(...lim.map((g) => g.coreMax ?? E.LEGACY_CORE_HP), 0),
  };
  const cards: Record<string, CardStat> = {};
  const newCard = (): CardStat => ({ plays: 0, sides: 0, score: 0, playsDecided: 0, playsWin: 0, moreGames: 0, moreWin: 0 });
  for (const id of Object.keys(E.CARDS)) cards[id] = newCard();
  for (const g of games) {
    const count: Record<string, number>[] = [{}, {}];
    for (const p of g.plays) {
      const c = (cards[p.card] ??= newCard());
      c.plays++;
      count[p.seat][p.card] = (count[p.seat][p.card] || 0) + 1;
      if (g.winner !== null) { c.playsDecided++; if (p.seat === g.winner) c.playsWin++; }
    }
    for (const s of [0, 1]) for (const id of Object.keys(count[s])) {
      cards[id].sides++;
      cards[id].score += g.winner === null ? 0.5 : g.winner === s ? 1 : 0;
    }
    for (const id of new Set([...Object.keys(count[0]), ...Object.keys(count[1])])) {
      const [a, b] = [count[0][id] || 0, count[1][id] || 0];
      if (a === b) continue;
      cards[id].moreGames++;
      const more = a > b ? 0 : 1;
      cards[id].moreWin += g.winner === null ? 0.5 : g.winner === more ? 1 : 0;
    }
  }
  out.cards = cards;
  const dmg: Record<string, DamageStat> = {};
  for (const g of games) for (const h of g.hits) {
    const d = (dmg[h.src] ??= { dmg: 0, core: 0, coreHits: 0, lethal: 0, kills: {}, fullKills: {} });
    d.dmg += h.dmg;
    if (h.target === 'コアサーバー') { d.core += h.dmg; d.coreHits++; if (h.killed) d.lethal++; }
    else if (h.killed) {
      d.kills[h.target] = (d.kills[h.target] || 0) + 1;
      if (h.fromFull) d.fullKills[h.target] = (d.fullKills[h.target] || 0) + 1;
    }
  }
  out.damage = dmg;
  const vsCpu = games.filter((g) => g.cpuSeat !== undefined && g.cpuSeat !== null);
  if (vsCpu.length) out.human = { games: vsCpu.length, wins: vsCpu.filter((g) => g.winner === 1 - g.cpuSeat!).length, draws: vsCpu.filter((g) => g.winner === null).length };
  return out;
}

const srcName = (E: EngineModule, src: string) => (src.startsWith('card:') ? `「${E.CARDS[src.slice(5) as Engine.CardId]?.name ?? src.slice(5)}」` : src);
const REASON: Record<string, string> = { base_destroyed: 'コアサーバーを落とした', turn_limit: '手番の上限（コアサーバーの耐久で判定）', resign: 'リタイア', abandoned: '人がいなくなった', restart: '設定を変えてやり直した', unfinished: '終わらなかった' };

export function report(E: EngineModule, sum: Summary, { title = 'バランス計測', notes = [] as string[], usedWin = false } = {}) {
  const n = sum.games;
  const L: string[] = [];
  L.push(`## ${title}`, '');
  for (const x of notes) L.push(`- ${x}`);
  L.push(`- 対戦数: ${n}`, '');

  const { firstWins, secondWins, draws } = sum.sides;
  L.push('### 先手・後手', '', '| | 勝ち | 割合 |', '|---|---:|---:|');
  L.push(`| 先手 | ${firstWins} | ${pct(firstWins, n)} |`, `| 後手 | ${secondWins} | ${pct(secondWins, n)} |`, `| 引き分け | ${draws} | ${pct(draws, n)} |`, '');
  if (sum.human) L.push(`人とコンピュータの対戦 ${sum.human.games} 局のうち、人の勝ち ${sum.human.wins}（${pct(sum.human.wins, sum.human.games)}）・引き分け ${sum.human.draws}`, '');

  L.push('### 決着の理由', '', '| 理由 | 局数 | 割合 |', '|---|---:|---:|');
  for (const [r, c] of Object.entries(sum.reasons).sort((a, b) => b[1] - a[1])) L.push(`| ${REASON[r] ?? r} | ${c} | ${pct(c, n)} |`);
  const tl = sum.turnLimit;
  if (tl.games) L.push('', `手番の上限（${sum.limit}手番）まで行った ${tl.games} 局: 終わりのコアサーバーの耐久は平均 ${tl.meanCoreHp!.toFixed(1)}（最大 ${tl.coreMax}）、両者の差は平均 ${tl.meanCoreGap!.toFixed(1)}、両方とも無傷が ${tl.untouched} 局`);
  L.push('');

  const t = sum.turns;
  L.push('### 1局の手番数（2人合わせて）', '', `平均 ${t.mean.toFixed(1)}・中央値 ${t.median}・最短 ${t.min}・最長 ${t.max}`, '', '| 手番 | 局数 | 割合 |', '|---|---:|---:|');
  for (const [k, c] of Object.entries(t.buckets)) L.push(`| ${k} | ${c} | ${pct(c, n)} |`);
  L.push('');

  L.push('### カード', '');
  if (usedWin) L.push('- 使った側の勝率: 1局の1席で1回以上使ったときの勝率（勝ち=1・引き分け=0.5）');
  L.push('- 勝った側の使用: 勝ち負けのついた対戦で、そのカードを使った回数のうち勝った側が使った割合');
  L.push('- 多く使った側の勝率: 両者の使った回数が違う対戦で、多く使った側の勝率（勝ち=1・引き分け=0.5）');
  L.push('- 50% より高いほど、使った側が勝っている。ただし勝っている側は手が多く打てるので、強さそのものより高めに出る', '');
  L.push(`| カード | コスト | 使われた回数 | 1局あたり | 使った局・席 |${usedWin ? ' 使った側の勝率 |' : ''} 勝った側の使用 | 多く使った側の勝率 |`, `|---|---:|---:|---:|---:|${usedWin ? '---:|' : ''}---:|---:|`);
  for (const [id, c] of Object.entries(sum.cards).filter(([, c]) => c.plays).sort((a, b) => b[1].plays - a[1].plays)) {
    L.push(`| ${E.CARDS[id as Engine.CardId]?.name ?? id} | ${E.CARDS[id as Engine.CardId]?.cost ?? '-'} | ${c.plays} | ${avg(c.plays, n)} | ${c.sides} |${usedWin ? ` ${pct(c.score, c.sides)} |` : ''} ${pct(c.playsWin, c.playsDecided)} | ${pct(c.moreWin, c.moreGames)}（${c.moreGames}局） |`);
  }
  L.push('');

  const dm = Object.entries(sum.damage);
  const coreTotal = dm.reduce((a, [, d]) => a + d.core, 0);
  L.push('### コアサーバーに入ったダメージの出どころ', '', `合計 ${coreTotal}（1局あたり ${avg(coreTotal, n)}）`, '');
  L.push('| 出どころ | ダメージ | 割合 | 当てた回数 | とどめ |', '|---|---:|---:|---:|---:|');
  for (const [src, d] of dm.filter(([, d]) => d.core).sort((a, b) => b[1].core - a[1].core)) {
    L.push(`| ${srcName(E, src)} | ${d.core} | ${pct(d.core, coreTotal)} | ${d.coreHits} | ${d.lethal} |`);
  }
  L.push('');

  L.push('### 与えたダメージと落としたユニット（出どころごと）', '', 'ダメージは、相手のユニット・ワーム・ボットネット・コアサーバーすべてに与えた分（耐久を超えた分は数えない）。', '');
  const cols = TARGETS.filter((x) => x !== 'コアサーバー' && dm.some(([, d]) => d.kills[x]));
  L.push(`| 出どころ | ダメージ | ${cols.join(' | ')} |`, `|---|---:|${cols.map(() => '---:').join('|')}|`);
  for (const [src, d] of dm.sort((a, b) => b[1].dmg - a[1].dmg)) {
    L.push(`| ${srcName(E, src)} | ${d.dmg} | ${cols.map((x) => d.kills[x] || 0).join(' | ')} |`);
  }
  L.push('');

  const lv1 = 'セキュリティbot Lv1';
  const full = dm.filter(([, d]) => d.kills[lv1]).sort((a, b) => (b[1].fullKills[lv1] || 0) - (a[1].fullKills[lv1] || 0));
  if (full.length) {
    L.push('### セキュリティbot Lv1 を、耐久が満タンのところから1手で落とした回数', '', 'カードは1枚で、IPS などは1回の手番の終わり（か、隣に入った1回）で落としたもの。', '');
    L.push('| 出どころ | 満タンから1手で | 落とした Lv1 のうちの割合 |', '|---|---:|---:|');
    for (const [src, d] of full) L.push(`| ${srcName(E, src)} | ${d.fullKills[lv1] || 0} | ${pct(d.fullKills[lv1] || 0, d.kills[lv1])} |`);
    L.push('');
  }
  return L.join('\n');
}
