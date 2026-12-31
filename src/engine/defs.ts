import {
  BOT_MOVES, INTRUDE_DMG, LEVELUP_HP, LEVEL_KILLS, GUARD_MAX_LV, FIREWALL_BLOCK, BASE_DMG, TOWER_HP, TOWER_DMG, FACTORY_HP, C2_HP, C2_CPU,
  C2_DRAW, WORM_ATK, WORM_HP, NEST_HP, NEST_CPU, NEST_DRAW, NEST_RESPAWN, FACTORY_PERIOD, C2_PERIOD, TARPIT_HP,
  BALANCER_HP, TIMEBOMB_HP, TIMEBOMB_TURNS, TIMEBOMB_RANGE, TIMEBOMB_DMG,
} from './constants.ts';
import { gainText, STD_ENERGY } from './energy.ts';
import type { EnergyRule } from './energy.ts';
import type { UnitDef, BuildDef, FoeDef } from './types.ts';

const DESC: Record<string, (R: EnergyRule, worms: boolean) => string> = {
  guard: (R) => `${R.inf ? '' : `CPU ${R.summon}で`}起動できる、自分の手で動かすユニット（盤に1人1体まで）。1手番に${BOT_MOVES}回動ける。敵を倒すと、もう1回動ける。動くたびに、隣のコアサーバー以外の敵のユニットすべてに、レベルの数だけダメージ。起動したときは Lv1 で、敵のユニットを${LEVEL_KILLS}体倒すたびに1レベル上がる（上限 Lv${GUARD_MAX_LV}）。敵のコアサーバーの隣にいれば、持ち主の手番が終わるたびに、レベルに関わらずそのコアサーバーに${INTRUDE_DMG}ダメージ。レベルが上がるたびに耐久の上限が${LEVELUP_HP}増え、耐久が全回復する。`,
  c2: (R) => `持ち主の${C2_PERIOD}手番ごとに、隣の空いているマスすべてに持ち主のワームを生む。ワームは、生まれたときに一番近い敵のコアサーバーへ向かい、持ち主と味方は攻撃しない。攻撃はしない。壊した敵は${gainText(R, C2_CPU, C2_DRAW)}。`,
  rat: (_R, worms) => `生まれたときに決まったコアサーバーへ、動くユニットをよけずに近い道を進む。先がふさがれば、敵なら攻撃し、味方なら待つ。${worms ? 'ボットネットのワームは中立。' : ''}C2サーバーのワームは持ち主のもの。`,
  nest: (R, worms) => `中立。${worms ? '数手番ごとにワームを生み、それぞれのコアサーバーへ順に送る。' : 'この対戦ではワームを出さない。'}落とした人は${gainText(R, NEST_CPU, NEST_DRAW)}。${R.inf || R.carry ? '' : '手番の終わりに落とした分のCPUは、次の自分の手番に使える。'}落ちると${NEST_RESPAWN}手番後に別の場所に湧き直す。`,
};
export const descOf = (kind: string, R: EnergyRule, worms: boolean): string => DESC[kind]?.(R, worms) ?? (UNIT[kind] ?? BUILD[kind] ?? FOE[kind]).desc;

export const AUTO_NAME = '自爆bot';
export const UNIT: Record<string, UnitDef> = {
  guard: { name: 'ランナー', hp: 6, leveled: true, desc: DESC.guard(STD_ENERGY, true) },
  heavy: { name: 'ファイアウォールbot', hp: 12, immobile: true, single: true, desc: `隣にいる自分のユニット（コアサーバー・設備も。ファイアウォールbotは除く）が相手やワームから受けるダメージを${FIREWALL_BLOCK}減らす（ワームは守らない。何体並んでも減らすのは${FIREWALL_BLOCK}まで）。自分では動けず、強制切断でも押されない（「アドレス交換」でだけ位置を変えられる）。` },
};
export const BUILD: Record<string, BuildDef> = {
  base: { name: 'コアサーバー', summon: true, aura: BASE_DMG, desc: `ここが落ちると負け。持ち主の手番が終わるたびに、隣にいる敵のユニットに${BASE_DMG}ダメージ。` },
  tower: { name: '侵入防止ノード（IPS）', hp: TOWER_HP, summon: true, watch: true, single: true, desc: `隣に入ってきた敵のユニットに${TOWER_DMG}ダメージ、隣にいる間は設置した人の手番が終わるたびに${TOWER_DMG}ダメージ。置いた手番の間は攻撃しない。` },
  factory: { name: 'ボットファクトリー', hp: FACTORY_HP, hpUntil: { rules: 71, hp: 6 }, makes: true, single: true, desc: `持ち主の${FACTORY_PERIOD}手番ごとに、隣の空いているマスすべてに自爆botを出す。工場は攻撃しない。` },
  c2: { name: 'C2サーバー', hp: C2_HP, hpUntil: { rules: 66, hp: 10 }, worms: true, single: true, desc: DESC.c2(STD_ENERGY, true) },
  tarpit: { name: 'ターピット', hp: TARPIT_HP, stops: true, single: true, desc: '敵のユニットは、この設備の隣のマスに動くと、その手番はもう動けない。攻撃はしない。' },
  timebomb: { name: 'タイムボム', hp: TIMEBOMB_HP, blasts: true, single: true, desc: `置いてから${TIMEBOMB_TURNS}回目の持ち主の手番の始めに爆発し、${TIMEBOMB_RANGE}マス以内の敵のユニットすべてに${TIMEBOMB_DMG}ダメージを与えて消える。奪われると、残りの数はそのままで、奪った人のものとして数える。` },
  balancer: { name: 'ロードバランサー', hp: BALANCER_HP, boosts: true, single: true, desc: '持ち主の手番の始めに、隣にある持ち主の設備の「次に働くまでの数」を、もう1つ進める。攻撃はしない。' },
};
export const FOE: Record<string, FoeDef> = {
  rat: { name: 'ワーム', hp: WORM_HP, atk: WORM_ATK, range: 1, desc: DESC.rat(STD_ENERGY, true) },
  nest: { name: 'ボットネット', hp: NEST_HP, nest: true, desc: DESC.nest(STD_ENERGY, true) },
};
