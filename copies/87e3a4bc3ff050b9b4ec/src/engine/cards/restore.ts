import { log } from '../effects.ts';
import { entName, pieceAt } from '../pieces.ts';
import { tile } from '../targets.ts';
import type { CardDef, Game, Piece, Seat } from '../types.ts';

export const restoreCard: CardDef = { name: 'バックアップ復元', en: 'Restore Backup', cost: 1, anyCpu: (S, _, a) => { const e = pieceAt(S, a[0])!; return e.maxHp - e.hp; }, type: '支援', text: '好きな数の CPU を払い、自分のランナー・bot・設備（コアサーバーも）のどれか1つの耐久を、払った CPU の数だけ回復する。', steps: [(S, s) => [...S.units, ...S.builds].filter((e) => e.owner === s && e.hp < e.maxHp).map(tile)], play: (S, s, a, _, n) => restore(S, s, pieceAt(S, a[0])!, Math.floor(n / restoreCard.cost)) };

function restore(S: Game, s: Seat, e: Piece, n: number) {
  const got = Math.min(n, e.maxHp - e.hp);
  e.hp += got;
  log(S, s, `${entName(e)}が${got}回復。`);
}
