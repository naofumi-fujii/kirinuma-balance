// Stand-in for the list of experimental rule changes (--rule), which is not part of this repository.
export const RULES: Record<string, { desc: string }> = {};
export const RULE_HELP = '  --rule   このリポジトリでは使えない';

export function parseRules(names: string[]): string[] {
  if (names.length) throw new Error('--rule は、このリポジトリでは使えません');
  return names;
}
export const patchRules = (src: string, _names: string[]) => src;
export const patchCpu = (src: string, _names: string[]) => src;
