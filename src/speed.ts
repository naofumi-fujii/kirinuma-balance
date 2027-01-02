import { hd, isBlast } from './engine.ts';
import type { Fx, Game, LogEntry, Pos } from './engine.ts';
import { PLAY_CARDS } from './play-fx.ts';
import type { AttackFx, PlayCard } from './play-fx.ts';

export type Speed = 1 | 2 | 4 | 'instant';
export const SPEEDS: Speed[] = [1, 2, 4, 'instant'];
export const DEFAULT_SPEED: Speed = 1;

export const STEP_MS = { cpuStep: 1000, move: 520, appear: 480, capture: 900, shutdown: 620, cardLead: 140 };
export const PLAYED_MS = { fly: 260, own: 800, other: 2500, shrink: 240 };
export const END_MS = 450;
export const FX_MS = { shot: 340, impact: 650, gap: 220 };
export const CARD_FX_MS = { crack: 400, burst: 640, zeroGap: 220, gather: 420, flow: 470, wave: 520, hit: 440, waveGap: 420, charge: 300, beam: 300, pierceHit: 480, pierceGap: 230, killOff: 460, killSmash: 640, killGap: 180, crashOn: 640, crashHit: 620, crashGap: 180, fbFork: 520, fbNext: 90, fbHit: 620, fbGap: 180, idsScan: 240, idsCharge: 160, idsBolt: 60, idsHit: 340, idsNearAim: 90, idsNearHit: 150, idsKo: 660,
  potDrop: 170, potTick: 120, potHit: 470, potGap: 210, twinDash: 240, twinNext: 380, twinHit: 480, twinGap: 220, sweepRing: 360, sweepSpread: 160, sweepHit: 450, sweepGap: 220,
  shoveLink: 280, shoveCut: 120, shoveSlam: 190, shoveHit: 480, shoveGap: 220, lungeOut: 210, lungeIn: 190, lungeCut: 90, lungeHit: 470, lungeGap: 220, swapGo: 400, swapWave: 100, swapHit: 480, swapGap: 220,
  jabFly: 200, jabHit: 430, jabGap: 220, lvRise: 380, lvWave: 100, lvHit: 480, lvGap: 220,
  bruteCharge: 220, bruteRun: 240, bruteMore: 420, bruteHit: 500, bruteGap: 220, escStep: 150, escMost: 800, escRing: 420, escTop: 420, dgDrop: 560, rwRun: 420, rwMore: 480, rwDone: 380,
  pingFly: 200, pingHit: 320, pingKo: 660, pingGap: 40,
  stepNext: 110, stepHit: 300, stepKo: 660, stepGap: 40,
  rigLink: 130, rigBreak: 160, rigLight: 520, rigGain: 900, rigNext: 130,
  patchWrap: 440, patchLock: 420, denyReach: 180, denyBreak: 560, rlDrain: 560, rlClamp: 480, ocRev: 480, ocFire: 560,
  plantBuild: 560, plantRun: 440, ipsRise: 280, ipsScan: 640, c2Rise: 320, c2Signal: 580, wallFall: 260, wallLand: 480, tarRise: 300, tarPour: 640, tarGrip: 680, bombSet: 300, bombArm: 660, lbRise: 280, lbWire: 700, lkRise: 280, lkClose: 640, rnRise: 280, rnSpread: 620, boostRun: 420, boostPop: 620,
  tbCount: 480, tbSpread: 110, tbHit: 560, tbGap: 230, hbRun: 300, rnFly: 280, rnHit: 300, rnKo: 660, rnGap: 40, blFly: 420, blHit: 420, blKo: 660, blGap: 80,
  dangerIn: 1100 };

export const KO_MS = { wait: 260, swarmWait: 110, pierceWait: 160, idsWait: 110, playWait: 110, small: 400, big: 540 };
export const isBigKo = (kind: string) => kind === 'base' || kind === 'nest';
export const fxFalls = (f: Partial<Pick<Fx, 'killed' | 'kind' | 'hp'>>) => !!f.killed || (f.kind === 'base' && f.hp !== undefined && f.hp <= 0);
export const DOWN_MS = { runner: 850, core: 2400, out: 1300 };
export const downOf = (f: Partial<Pick<Fx, 'killed' | 'kind' | 'hp' | 'auto'>>): 'runner' | 'core' | null => (!fxFalls(f) ? null : f.kind === 'base' ? 'core' : f.kind === 'guard' && !f.auto ? 'runner' : null);

export function parseSpeed(v: unknown): Speed | null {
  return SPEEDS.find((s) => String(s) === String(v)) ?? null;
}

export function scaledMs(ms: number, speed: Speed) {
  return speed === 'instant' ? 0 : ms / speed;
}

export function playedMs(own: boolean, speed: Speed, rush = 1) {
  const at = (ms: number) => scaledMs(ms, speed) * rush, { fly, shrink } = PLAYED_MS, end = fly + (own ? PLAYED_MS.own : PLAYED_MS.other);
  return { fly: at(fly), end: at(end), ms: at(end + shrink) };
}

export function speedLabel(speed: Speed) {
  return speed === 'instant' ? '即時' : `x${speed}`;
}

export function nextSpeed(speed: Speed) {
  return SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
}

export const anyCpuScale = (cpu = 1) => (Math.min(20, Math.max(1, cpu)) - 1) / 19;

type FxTiming = Pick<AttackFx, 'id' | 'from' | 'to' | 'card' | 'play' | 'begin' | 'cpu'> & Partial<Pick<Fx, 'by' | 'killed' | 'kind' | 'hp' | 'turn'>>;
const isIds = (f: Pick<FxTiming, 'card'>) => f.card === 'ids' || f.card === 'idsNear';
const isSwarm = (f: Pick<FxTiming, 'card'>) => f.card === 'auto' || f.card === 'aura' || f.card === 'intrude' || f.card === 'boom';
export function fxGroupSize(list: readonly FxTiming[]): number {
  const first = list[0], cut = list.findIndex((f) => f.begin !== first.begin);
  if (cut > 0) return fxGroupSize(list.slice(0, cut));
  if (first?.play !== undefined) {
    const end = list.findIndex((f) => f.play !== first.play);
    return end < 0 ? list.length : end;
  }
  if (first?.card === 'pierce' && first.from) {
    const { from, to } = first, d0 = hd(from, to);
    let n = 1;
    for (let last = d0; n < list.length; n++) {
      const f = list[n], d = hd(from, f.to);
      if (f.card !== 'pierce' || f.from?.q !== from.q || f.from?.r !== from.r || d <= last) break;
      if ((f.to.q - from.q) * d0 !== (to.q - from.q) * d || (f.to.r - from.r) * d0 !== (to.r - from.r) * d) break;
      last = d;
    }
    return n;
  }
  if (first && isSwarm(first)) {
    const shots = new Set<string>();
    for (const f of list) {
      const k = `${f.card}|${f.from?.q},${f.from?.r}|${f.id}`;
      if (!isSwarm(f) || shots.has(k)) break;
      shots.add(k);
    }
    return shots.size;
  }
  if (isBlast(first?.card)) {
    const at = first.from ?? first.to, end = list.findIndex((f, i) => i > 0 && (f.card !== first.card || f.from?.q !== at.q || f.from.r !== at.r));
    return end < 0 ? list.length : end;
  }
  if (first?.card === 'forkbomb') {
    const end = list.findIndex((f, i) => i > 0 && (f.card !== 'forkbomb' || !f.from || hd(f.from, f.to) === 0));
    return end < 0 ? list.length : end;
  }
  if (first?.card === 'ransomware') {
    const seen = new Set<string>();
    for (const f of list) {
      const k = `${f.from?.q},${f.from?.r}|${f.id}`;
      if (f.card !== 'ransomware' || f.turn !== first.turn || seen.has(k)) break;
      seen.add(k);
    }
    return seen.size;
  }
  if (first?.card === 'step') {
    const seen = new Set<number>();
    for (const f of list) {
      if (f.card !== 'step' || seen.has(f.id) || f.from?.q !== first.from?.q || f.from?.r !== first.from?.r) break;
      seen.add(f.id);
    }
    return seen.size;
  }
  if (first && isIds(first)) {
    const shots = new Set<string>();
    for (const f of list) {
      const k = `${f.from?.q},${f.from?.r}|${f.id}`;
      if (f.card !== first.card || shots.has(k) || (f.card === 'ids' && f.by !== first.by)) break;
      shots.add(k);
    }
    return shots.size;
  }
  if (first?.card !== 'ddos') return Math.min(1, list.length);
  const seen = new Set<number>();
  for (const f of list) {
    if (f.card !== 'ddos' || seen.has(f.id) || f.from?.q !== first.from?.q || f.from?.r !== first.from?.r) break;
    seen.add(f.id);
  }
  return seen.size;
}
export function fxByTarget<T extends AttackFx>(list: readonly T[]): { ev: T; from: Pos[] }[] {
  const out = new Map<number, { ev: T; from: Pos[] }>();
  for (const f of list) {
    const x = out.get(f.id), blocked = (x?.ev.blocked ?? 0) + (f.blocked ?? 0), capped = f.capped ?? x?.ev.capped;
    const ev = x ? { ...f, from: x.ev.from, before: x.ev.before, dmg: x.ev.dmg + f.dmg, ...(blocked ? { blocked } : {}), ...(capped ? { capped } : {}) } : f;
    out.set(f.id, { ev, from: [...(x?.from ?? []), ...(f.from ? [f.from] : [])] });
  }
  return [...out.values()];
}
const isPlayCard = (card: AttackFx['card']): card is PlayCard => PLAY_CARDS.some((c) => c === card);
export function playMsOf(card: PlayCard, n: number, cpu?: number, falls = false) {
  const c = CARD_FX_MS;
  if (card === 'pot') return c.potDrop + c.potTick * 3 + c.potHit + c.potGap;
  if (card === 'twin') return c.twinDash + c.twinNext * (n - 1) + c.twinHit + c.twinGap;
  if (card === 'shove') return c.shoveLink + c.shoveCut + c.shoveSlam * (n - 1) + c.shoveHit + c.shoveGap;
  if (card === 'lunge') return c.lungeOut + c.lungeIn + c.lungeCut + c.lungeHit + c.lungeGap;
  if (card === 'swap') return c.swapGo + c.swapWave + c.swapHit + c.swapGap;
  if (card === 'jab') return c.jabFly + c.jabHit + c.jabGap;
  if (card === 'ping') return c.pingFly + (falls ? c.pingKo : c.pingHit) + c.pingGap;
  if (card === 'brute') return c.bruteCharge + c.bruteRun + c.bruteMore * anyCpuScale(cpu) + c.bruteHit + c.bruteGap;
  if (card === 'levelup') return c.lvRise + c.lvWave + c.lvHit + c.lvGap;
  return c.sweepRing + c.sweepSpread + c.sweepHit + c.sweepGap;
}
export function backlashLast<T extends FxTiming & Partial<Pick<Fx, 'before'>>>(list: readonly T[]): T[] {
  const isBack = (f: T) => f.card === 'backlash', hits = list.filter((f) => !isBack(f));
  if (!hits.length || isBack(list[0]) || hits.length === list.length) return [...list];
  const next = hits[fxGroupSize(hits)], end = next ? list.indexOf(next) : list.length, group = list.slice(0, end);
  const lost = (f: T) => (f.before ?? 0) - (f.hp ?? 0), owed = new Map<number, number>();
  const first = group.flatMap((f) => {
    const k = owed.get(f.id) ?? 0;
    if (isBack(f)) { owed.set(f.id, k + lost(f)); return []; }
    return [k ? { ...f, before: f.before! + k, hp: f.hp! + k, killed: false } : f];
  });
  const back = group.filter(isBack).map((f) => {
    const last = group.findLast((x) => x.id === f.id)!, rest = owed.get(f.id)! - lost(f);
    owed.set(f.id, rest);
    return { ...f, before: last.hp! + rest + lost(f), hp: last.hp! + rest, killed: !rest && !!last.killed };
  });
  return [...first, ...back, ...list.slice(end)];
}
export function fxTotalMs(all: readonly FxTiming[]) {
  const c = CARD_FX_MS;
  let ms = 0;
  for (let list = backlashLast(all), n = 0; list.length; list = backlashLast(list.slice(n))) {
    n = fxGroupSize(list);
    const card = list[0].card, group = list.slice(0, n), falls = group.some(fxFalls);
    if (group.some((f) => downOf(f) === 'core')) ms += DOWN_MS.out - KO_MS.big;
    if (isPlayCard(card)) { ms += playMsOf(card, n, list[0].cpu, falls); continue; }
    if (isBlast(card)) { ms += c.tbCount + (card === 'hexbomb' ? c.hbRun : c.tbSpread) + c.tbHit + c.tbGap; continue; }
    if (card === 'forkbomb') { ms += c.fbFork + c.fbNext * (n - 1) + c.fbHit + c.fbGap; continue; }
    if (card === 'ransomware') { ms += c.rnFly + (falls ? c.rnKo : c.rnHit) + c.rnGap; continue; }
    if (card === 'backlash') { ms += c.blFly + (falls ? c.blKo : c.blHit) + c.blGap; continue; }
    if (card === 'step') { ms += c.stepNext * (n - 1) + (falls ? c.stepKo : c.stepHit) + c.stepGap; continue; }
    ms += card === 'ids' ? c.idsScan + c.idsCharge + c.idsBolt + (falls ? c.idsKo : c.idsHit) : card === 'idsNear' ? c.idsNearAim + c.idsBolt + (falls ? c.idsKo : c.idsNearHit) : card === 'zeroday' ? c.crack + c.burst + c.zeroGap : card === 'ddos' ? c.gather + c.flow + c.wave + c.hit + c.waveGap : card === 'pierce' ? c.charge + c.beam + c.pierceHit + c.pierceGap : card === 'kill' ? c.killOff + c.killSmash + c.killGap : card === 'bluescreen' ? c.crashOn + c.crashHit + c.crashGap : FX_MS.shot + FX_MS.impact + FX_MS.gap;
  }
  return ms;
}

export const isTurnHead = (l: LogEntry) => l.by === null && l.text.startsWith('―');
export function comboOf(logs: LogEntry[]): number {
  return logs.slice(logs.findLastIndex(isTurnHead) + 1).filter((l) => l.card).length;
}
export const RUSH_FROM = 3;
export const RUSH = 0.5;
export const rushOf = (S: Pick<Game, 'energyMode' | 'logs'>) => (S.energyMode && comboOf(S.logs) > RUSH_FROM ? RUSH : 1);

export function cpuDelayMs(speed: Speed, fx: readonly FxTiming[] = [], rush = 1) {
  return scaledMs(STEP_MS.cpuStep + fxTotalMs(fx), speed) * rush;
}
