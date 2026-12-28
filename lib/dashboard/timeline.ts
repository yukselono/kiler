/**
 * Panodaki tarih çizelgesinin ölçeği (saf): bugünden başlayan ortak eksen, çubuk konumları ve süre işaretleri.
 * Eksen karekökle açılır: yakın tarihler geniş, uzak tarihler dar yer kaplar; birkaç haftası kalan ürün de okunur.
 */
import { addMonths, diffDays } from "@/lib/dates";

const MIN_MONTHS = 6;
/** Daha uzak tarihler (2036'da dolan pil) ekseni sıkıştırmasın: çubuk sağ kenarda kesilir, tarih yazıyla durur */
const MAX_MONTHS = 36;
const TICKS: readonly [number, string][] = [
  [1, "1 ay"],
  [3, "3 ay"],
  [6, "6 ay"],
  [12, "1 yıl"],
  [24, "2 yıl"],
];
/** İki işaret arasında en az bu kadar yer olsun (%); "Bugün" yazısı soldadır */
const TICK_GAP = 11;
const FIRST_TICK = 22;

export interface TimelineScale {
  months: number;
  /** Günün eksendeki yeri, 0–100 (dışarıda kalan kenara yapışır) */
  at: (iso: string) => number;
  ticks: { at: number; label: string }[];
}

export function timelineScale(today: string, expiries: readonly string[]): TimelineScale {
  const last = expiries.reduce((a, b) => (a > b ? a : b), today);
  const months = Math.min(MAX_MONTHS, Math.max(MIN_MONTHS, Math.ceil(diffDays(today, last) / 30.4)));
  const total = diffDays(today, addMonths(today, months));
  const at = (iso: string) => Math.round(Math.sqrt(Math.min(1, Math.max(0, diffDays(today, iso) / total))) * 1000) / 10;
  const ticks: TimelineScale["ticks"] = [];
  for (const [m, label] of TICKS) {
    const x = at(addMonths(today, m));
    if (x < FIRST_TICK || x > 94 || (ticks.length && x - ticks[ticks.length - 1].at < TICK_GAP)) continue;
    ticks.push({ at: x, label });
  }
  return { months, at, ticks };
}

/** Son 30 gün: "Gördüm" denmiş olsa da tüketilecekler arasında kalır */
export const SOON_DAYS = 30;

/** Çizelgenin altındaki iki liste: şimdi tüketilip yenilenecekler ve başlama gününe göre sıradakiler */
export function splitTimeline<T extends { daysLeft: number; due: boolean; hidden: boolean; start: string }>(entries: readonly T[]): { due: T[]; next: T[] } {
  const soon = (e: T) => e.daysLeft <= SOON_DAYS;
  return {
    due: entries.filter((e) => soon(e) || (e.due && !e.hidden)),
    next: entries.filter((e) => !e.due && !soon(e)).sort((a, b) => a.start.localeCompare(b.start)),
  };
}
