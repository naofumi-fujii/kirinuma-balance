import type { CardId } from '../../src/engine.ts';
import type { SimRecord } from './sim.ts';

export const SAMPLE_DECKS: Record<string, { name: string; deck: CardId[] | null; archetype?: boolean; combo?: boolean }> = {
  standard: { name: '標準', deck: null },
  attack: {
    name: '攻め',
    deck: ['jab', 'jab', 'twin', 'twin', 'lunge', 'lunge', 'shove', 'shove', 'levelup', 'root', 'factory', 'pierce'],
  },
  defense: {
    name: '守り',
    deck: ['jab', 'jab', 'tower', 'sweep', 'sweep', 'heal', 'heal', 'lunge', 'shove', 'levelup', 'heavy', 'kill'],
  },
  economy: {
    name: '資源',
    deck: ['jab', 'tower', 'heal', 'twin', 'twin', 'lunge', 'levelup', 'levelup', 'root', 'root', 'factory', 'c2'],
  },
  swarm: {
    name: '物量',
    archetype: true,
    deck: ['jab', 'jab', 'twin', 'twin', 'lunge', 'lunge', 'shove', 'shove', 'factory', 'c2', 'heavy', 'heal'],
  },
  elite: {
    name: '一点突破',
    archetype: true,
    deck: ['jab', 'jab', 'heal', 'heal', 'twin', 'twin', 'lunge', 'lunge', 'levelup', 'levelup', 'swap', 'swap'],
  },
  area: {
    name: '範囲',
    archetype: true,
    deck: ['jab', 'jab', 'tower', 'sweep', 'sweep', 'heal', 'heal', 'pot', 'pot', 'pierce', 'pierce', 'heavy'],
  },
  root2: {
    name: '奪取2枚',
    combo: true,
    deck: ['jab', 'jab', 'tower', 'sweep', 'twin', 'lunge', 'shove', 'levelup', 'root', 'root', 'factory', 'c2'],
  },
  kill2: {
    name: '破壊2枚',
    combo: true,
    deck: ['jab', 'jab', 'tower', 'heal', 'twin', 'lunge', 'levelup', 'root', 'factory', 'c2', 'kill', 'kill'],
  },
  rootkill: {
    name: '奪取2枚と破壊2枚',
    combo: true,
    deck: ['jab', 'jab', 'tower', 'twin', 'lunge', 'levelup', 'root', 'root', 'factory', 'c2', 'kill', 'kill'],
  },
  heavy2: {
    name: '重い攻撃2枚ずつ',
    combo: true,
    deck: ['jab', 'jab', 'tower', 'twin', 'twin', 'levelup', 'levelup', 'root', 'pot', 'pot', 'pierce', 'pierce'],
  },
  heavyNoIds: {
    name: '重い攻撃（IPSなし）',
    combo: true,
    deck: ['jab', 'jab', 'twin', 'twin', 'levelup', 'levelup', 'root', 'root', 'pot', 'pot', 'pierce', 'pierce'],
  },
  light2: {
    name: '軽いカード2枚ずつ',
    combo: true,
    deck: ['jab', 'jab', 'sweep', 'sweep', 'heal', 'heal', 'lunge', 'lunge', 'shove', 'shove', 'swap', 'swap'],
  },
  auto2: {
    name: '重い設備',
    combo: true,
    deck: ['jab', 'jab', 'tower', 'twin', 'twin', 'lunge', 'levelup', 'levelup', 'root', 'root', 'factory', 'c2'],
  },
};

export function parseDeckPair(s: string): [string, string] {
  const pair = s.split(',');
  if (pair.length !== 2 || pair.some((x) => !SAMPLE_DECKS[x])) throw new Error(`--decks は ${Object.keys(SAMPLE_DECKS).join('・')} から2つをカンマでつなぎます`);
  return pair as [string, string];
}

export function deckTally(games: SimRecord[], [a, b]: [string, string]) {
  let win = 0, lose = 0, draw = 0;
  for (const g of games) {
    if (g.winner === null) draw++;
    else if (g.winner === (a === b ? 0 : g.deckNames!.indexOf(a))) win++;
    else lose++;
  }
  return { win, lose, draw, rate: (win + draw / 2) / games.length * 100 };
}

export function deckReport(games: SimRecord[], [a, b]: [string, string]) {
  const { win, lose, draw, rate } = deckTally(games, [a, b]);
  const na = SAMPLE_DECKS[a].name;
  return `山札: ${na}（${a}）対 ${SAMPLE_DECKS[b].name}（${b}）。${na} の ${win}勝 ${lose}敗 ${draw}分（${na} の勝率 ${rate.toFixed(1)}%）`;
}
