import type { CardId } from './engine.ts';

export type CpuDeckId = 'standard' | 'attack' | 'builds' | 'runner' | 'factoryType' | 'economy' | 'swarm';
export const CPU_DECKS: Record<CpuDeckId, { name: string; deck: CardId[] | null }> = {
  standard: { name: '標準', deck: null },
  attack: { name: '攻め', deck: ['jab', 'jab', 'twin', 'twin', 'lunge', 'lunge', 'shove', 'shove', 'levelup', 'root', 'factory', 'pierce'] },
  builds: { name: '設備', deck: ['jab', 'jab', 'tower', 'twin', 'twin', 'lunge', 'lunge', 'factory', 'c2', 'tarpit', 'timebomb', 'balancer'] },
  runner: { name: 'ランナー育成', deck: ['jab', 'tower', 'twin', 'twin', 'lunge', 'lunge', 'shove', 'levelup', 'levelup', 'root', 'swap', 'swap'] },
  factoryType: { name: '工場', deck: ['jab', 'jab', 'twin', 'twin', 'factory', 'c2', 'swap', 'heavy', 'brute', 'brute', 'tarpit', 'balancer'] },
  economy: { name: '資源', deck: ['jab', 'tower', 'heal', 'twin', 'twin', 'lunge', 'levelup', 'levelup', 'root', 'root', 'factory', 'c2'] },
  swarm: { name: '物量', deck: ['jab', 'jab', 'twin', 'twin', 'lunge', 'lunge', 'shove', 'shove', 'factory', 'c2', 'heavy', 'heal'] },
};
export const CPU_DECK_IDS = Object.keys(CPU_DECKS) as CpuDeckId[];

export type CpuDeckChoice = 'standard' | 'random';
export const CPU_DECK_CHOICES: CpuDeckChoice[] = ['standard', 'random'];
export const parseCpuDeckChoice = (x: unknown): CpuDeckChoice => (x === 'random' ? 'random' : 'standard');

export function pickCpuDeck(r: number, prev: CpuDeckId | null = null): CpuDeckId {
  const ids = CPU_DECK_IDS.filter((id) => id !== prev);
  return ids[Math.floor(r * ids.length)];
}
