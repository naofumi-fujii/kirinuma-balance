import { CPU_LEVELS, CPU_LEVEL_NAMES } from '../../src/cpu.ts';
import type { CpuLevel } from '../../src/cpu.ts';

export const DEEP = 'deep' as CpuLevel;
export const DEEP_SEARCH = { width: 6, depth: 4, budget: 800 };
export const SIM_LEVELS: CpuLevel[] = [...CPU_LEVELS, DEEP];
export const SIM_LEVEL_NAMES: Record<string, string> = { ...CPU_LEVEL_NAMES, [DEEP]: '深く読むハッカー' };
export const SIM_LEVEL_SHORT: Record<string, string> = { ...SIM_LEVEL_NAMES, normal: 'ふつう', [DEEP]: '強い' };

export function parseLevels(value: string): CpuLevel[] {
  const levels = [...new Set(value.split(','))] as CpuLevel[];
  if (levels.length > 2 || levels.some((x) => !SIM_LEVELS.includes(x))) throw new Error(`--level は ${SIM_LEVELS.join('・')} の1つか、2つをカンマでつなぎます`);
  return levels;
}

export const addDeep = (src: string): string => `${src}
Object.assign(LEVELS, { ${DEEP}: { ...LEVELS.normal, ...${JSON.stringify(DEEP_SEARCH)} } });
Object.assign(LEVEL_CARDS, { ${DEEP}: LEVEL_CARDS.normal });
`;

export const withDeep = (levels: readonly string[], rules: string[]): string[] => (levels.includes(DEEP) && !rules.includes(DEEP) ? [...rules, DEEP] : rules);
