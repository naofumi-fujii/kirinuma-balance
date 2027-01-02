import { parseSpeed } from './speed.ts';
import type { Speed } from './speed.ts';

export type BoardView = '2d' | '3d';

export interface SeatPrefs { speed: Speed | null; view: BoardView | null; rules: boolean }

export interface SeatUi { speed: Speed | null; speedChanged: boolean; view: BoardView | null; viewChanged: boolean; reconnects: number; rules: boolean }

export const emptyPrefs = (): SeatPrefs => ({ speed: null, view: null, rules: false });

export function startUi(p: SeatPrefs | null | undefined): SeatUi {
  return { speed: p?.speed ?? null, speedChanged: false, view: p?.view ?? null, viewChanged: false, reconnects: 0, rules: !!p?.rules };
}

export function parseView(v: unknown): BoardView | null {
  return v === '2d' || v === '3d' ? v : null;
}

export function notePref(ui: SeatUi, key: 'speed' | 'view', value: Speed | BoardView) {
  if (key === 'speed') {
    const s = parseSpeed(value);
    if (s === null) return;
    if (ui.speed !== null && ui.speed !== s) ui.speedChanged = true;
    ui.speed = s;
  } else {
    const v = parseView(value);
    if (v === null) return;
    if (ui.view !== null && ui.view !== v) ui.viewChanged = true;
    ui.view = v;
  }
}

export function speedColumn(s: Speed | null) {
  return s === null ? null : s === 'instant' ? 'instant' : `x${s}`;
}
