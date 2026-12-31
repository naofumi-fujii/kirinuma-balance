import { hd } from './engine.ts';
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
export const CARD_FX_MS = { crack: 400, burst: 640, zeroGap: 220, gather: 420, flow: 470, wave: 520, hit: 440, waveGap: 420, charge: 300, beam: 300, pierceHit: 480, pierceGap: 230, killOff: 460, killSmash: 640, killGap: 180, idsScan: 240, idsCharge: 160, idsBolt: 60, idsHit: 340, idsNearAim: 90, idsNearHit: 150, idsKo: 660,
  potDrop: 170, potTick: 120, potHit: 470, potGap: 210, twinDash: 240, twinNext: 380, twinHit: 480, twinGap: 220, sweepRing: 360, sweepSpread: 160, sweepHit: 450, sweepGap: 220,
  shoveLink: 280, shoveCut: 120, shoveSlam: 190, shoveHit: 480, shoveGap: 220, lungeOut: 210, lungeIn: 190, lungeCut: 90, lungeHit: 470, lungeGap: 220, swapGo: 400, swapWave: 100, swapHit: 480, swapGap: 220,
  jabFly: 200, jabHit: 430, jabGap: 220, lvRise: 380, lvWave: 100, lvHit: 480, lvGap: 220,
  bruteCharge: 220, bruteRun: 240, bruteMore: 420, bruteHit: 500, bruteGap: 220, escStep: 150, escMost: 800, escRing: 420, escTop: 420, rwRun: 420, rwMore: 480, rwDone: 380,
  stepNext: 110, stepHit: 300, stepKo: 660, stepGap: 40,
  rigLink: 130, rigBreak: 160, rigLight: 520, rigGain: 900, rigNext: 130,
  patchWrap: 440, patchLock: 420, denyReach: 180, denyBreak: 560, rlDrain: 560, rlClamp: 480,
  plantBuild: 560, plantRun: 440, ipsRise: 280, ipsScan: 640, c2Rise: 320, c2Signal: 580, wallFall: 260, wallLand: 480, tarRise: 300, tarPour: 640, tarGrip: 680, bombSet: 300, bombArm: 660, lbRise: 280, lbWire: 700, boostRun: 420, boostPop: 620,
  tbCount: 480, tbSpread: 110, tbHit: 560, tbGap: 230,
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

type FxTiming = Pick<AttackFx, 'id' | 'from' | 'to' | 'card' | 'play' | 'begin' | 'cpu'> & Partial<Pick<Fx, 'by' | 'killed' | 'kind' | 'hp'>>;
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
  if (first?.card === 'timebomb') {
    const at = first.from ?? first.to, end = list.findIndex((f, i) => i > 0 && (f.card !== 'timebomb' || f.from?.q !== at.q || f.from.r !== at.r));
    return end < 0 ? list.length : end;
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
    const x = out.get(f.id), blocked = (x?.ev.blocked ?? 0) + (f.blocked ?? 0);
    const ev = x ? { ...f, from: x.ev.from, before: x.ev.before, dmg: x.ev.dmg + f.dmg, ...(blocked ? { blocked } : {}) } : f;
    out.set(f.id, { ev, from: [...(x?.from ?? []), ...(f.from ? [f.from] : [])] });
  }
  return [...out.values()];
}
const isPlayCard = (card: AttackFx['card']): card is PlayCard => PLAY_CARDS.some((c) => c === card);
export function playMsOf(card: PlayCard, n: number, cpu?: number) {
  const c = CARD_FX_MS;
  if (card === 'pot') return c.potDrop + c.potTick * 3 + c.potHit + c.potGap;
  if (card === 'twin') return c.twinDash + c.twinNext * (n - 1) + c.twinHit + c.twinGap;
  if (card === 'shove') return c.shoveLink + c.shoveCut + c.shoveSlam * (n - 1) + c.shoveHit + c.shoveGap;
  if (card === 'lunge') return c.lungeOut + c.lungeIn + c.lungeCut + c.lungeHit + c.lungeGap;
  if (card === 'swap') return c.swapGo + c.swapWave + c.swapHit + c.swapGap;
  if (card === 'jab') return c.jabFly + c.jabHit + c.jabGap;
  if (card === 'brute') return c.bruteCharge + c.bruteRun + c.bruteMore * anyCpuScale(cpu) + c.bruteHit + c.bruteGap;
  if (card === 'levelup') return c.lvRise + c.lvWave + c.lvHit + c.lvGap;
  return c.sweepRing + c.sweepSpread + c.sweepHit + c.sweepGap;
}
export function fxTotalMs(list: readonly FxTiming[]) {
  const c = CARD_FX_MS;
  let ms = 0;
  for (let i = 0, n = 0; i < list.length; i += n) {
    n = fxGroupSize(list.slice(i));
    const card = list[i].card, group = list.slice(i, i + n), falls = group.some(fxFalls);
    if (group.some((f) => downOf(f) === 'core')) ms += DOWN_MS.out - KO_MS.big;
    if (isPlayCard(card)) { ms += playMsOf(card, n, list[i].cpu); continue; }
    if (card === 'timebomb') { ms += c.tbCount + c.tbSpread + c.tbHit + c.tbGap; continue; }
    if (card === 'step') { ms += c.stepNext * (n - 1) + (falls ? c.stepKo : c.stepHit) + c.stepGap; continue; }
    ms += card === 'ids' ? c.idsScan + c.idsCharge + c.idsBolt + (falls ? c.idsKo : c.idsHit) : card === 'idsNear' ? c.idsNearAim + c.idsBolt + (falls ? c.idsKo : c.idsNearHit) : card === 'zeroday' ? c.crack + c.burst + c.zeroGap : card === 'ddos' ? c.gather + c.flow + c.wave + c.hit + c.waveGap : card === 'pierce' ? c.charge + c.beam + c.pierceHit + c.pierceGap : card === 'kill' ? c.killOff + c.killSmash + c.killGap : FX_MS.shot + FX_MS.impact + FX_MS.gap;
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
