// Stand-in for the list of experimental rule changes (--rule), which is not part of this repository.
// A measurement that uses one of them gets the finished copy of the rules in copies/ instead, and {{rule:name}} is replaced with the description after the results are taken back.
export const RULES: Record<string, { desc: string }> = new Proxy({}, { get: (_, name) => ({ desc: `{{rule:${String(name)}}}` }) });
export const ruleOf = (name: string): { desc: string } | undefined => RULES[name];
export const RULE_HELP = '  --rule   このリポジトリでは使えない';
export const parseRules = (names: string[]): string[] => names;

function refuse(src: string, names: string[]): string {
  if (names.length) throw new Error('--rule は、このリポジトリでは使えません');
  return src;
}
export const patchRules = refuse;
export const patchCpu = refuse;
