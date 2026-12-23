/**
 * Tüketim planı (saf; SPEC §5.21): tarihi olan her lot için "ne zaman tüketmeye başlamalı?".
 *
 * Tüketilen ürün (STT/TETT): bitiş hedefi = son tarih − pay (varsayılan 30 gün); başlangıç = bitiş − miktar ÷ aylık hız.
 * Aynı üründen birden çok lot varsa ilk giren ilk çıkar: sondan başa hesaplanır, sonraki lotun başlangıcı öncekinin en geç
 * bitişidir. Hız ürüne göre tahmindir (`use-rate.ts`): ayda N paket (kg ve L: 1 birim = 1 paket; kcal paket kalorisiyle). Katsayılar hepsini birlikte ölçekler.
 * Değiştirilen ürün (ilaç, pil, filtre): miktardan bağımsız, son tarihten REPLACE_DAYS önce yenisi alınır.
 */
import { addDays, diffDays, normalizeTr } from "@/lib/dates";
import { convertUnit } from "@/lib/engine/units";
import type { DateType } from "@/lib/engine/types";
import { BASE_PEOPLE, BASE_RATE, monthlyRate, scalesWithPeople } from "./use-rate";

export const REPLACE_DAYS = 60;
const MONTH = 30;
/** İçme suyu kendi hızıyla: kişi başı günde 1,5 L; adetle girilmişse 5 L'lik ambalaj varsayılır */
const WATER_L_PER_PERSON_DAY = 1.5;
const WATER_PACK_L = 5;
/** Kaloriyle girilen stokta paket kalorisi bilinmiyorsa */
const KCAL_PER_PACK = 500;

export interface UseLot {
  id: string;
  slug: string;
  name: string;
  category: string;
  quantity: number;
  unit: string;
  dateType: DateType;
  /** Kaloriyle girilen stoğu pakete çevirmek için (ürün, yoksa katalog) */
  kcalPerPack?: number | null;
  /** Etkin son gün (açılmışsa açılış sınırı) */
  expiry: string | null;
}

export interface UseSettings {
  /** İki kişilik evde orta hızdaki üründen ayda kaç paket; diğer ürünlerin hızı buna oranlanır */
  packsPerMonth: number;
  /** Son tarihten kaç gün önce bitmiş olsun */
  marginDays: number;
  /** Kilerden yiyen kişi (`eaterCount`) */
  people: number;
}

export interface UseEntry {
  lotId: string;
  kind: "consume" | "replace";
  expiry: string;
  daysLeft: number;
  /** Bu günden itibaren tüketmeye başlanmalı / yenisi alınmalı */
  start: string;
  due: boolean;
  /** Bu hızla son tarihe kadar yetişmez (öndeki lotlar dahil) */
  tooMany: boolean;
}

/** Lotun tamamı kaç ayda tüketilir */
function monthsToUse(l: UseLot, s: UseSettings): number {
  const litres = convertUnit(l.quantity, l.unit, "L");
  if (l.category === "Su") {
    return (litres ?? l.quantity * WATER_PACK_L) / (Math.max(1, s.people) * WATER_L_PER_PERSON_DAY * MONTH);
  }
  const kcal = convertUnit(l.quantity, l.unit, "kcal");
  const packs = kcal !== null ? kcal / (l.kcalPerPack && l.kcalPerPack > 0 ? l.kcalPerPack : KCAL_PER_PACK) : litres ?? convertUnit(l.quantity, l.unit, "kg") ?? l.quantity;
  const people = scalesWithPeople(l.slug, l.category) ? Math.max(1, s.people) / BASE_PEOPLE : 1;
  return packs / (monthlyRate(l.slug, l.name) * people * Math.max(0.05, s.packsPerMonth / BASE_RATE));
}

/** Tarihi geçmemiş, tarihli lotlar; son tarihe göre sıralı. */
export function buildUsePlan(lots: readonly UseLot[], today: string, s: UseSettings): UseEntry[] {
  const groups = new Map<string, (UseLot & { expiry: string })[]>();
  const out: UseEntry[] = [];
  for (const l of lots) {
    if (!l.expiry || l.expiry < today || !(l.quantity > 0) || l.dateType === "check") continue;
    const daysLeft = diffDays(today, l.expiry);
    if (l.dateType !== "TETT" && l.dateType !== "STT") {
      const start = addDays(l.expiry, -REPLACE_DAYS);
      out.push({ lotId: l.id, kind: "replace", expiry: l.expiry, daysLeft, start, due: start <= today, tooMany: false });
      continue;
    }
    const key = `${l.slug}|${normalizeTr(l.name)}`;
    groups.set(key, [...(groups.get(key) ?? []), { ...l, expiry: l.expiry }]);
  }
  for (const group of groups.values()) {
    group.sort((a, b) => (a.expiry < b.expiry ? -1 : a.expiry > b.expiry ? 1 : a.id < b.id ? -1 : 1));
    // İleri: bu hızla yetişir mi?
    let total = 0;
    const tooMany = group.map((l) => {
      total += monthsToUse(l, s) * MONTH;
      return Math.floor(total) > diffDays(today, l.expiry);
    });
    // Geri: en geç başlangıç
    let next: string | null = null;
    for (let i = group.length - 1; i >= 0; i--) {
      const l = group[i];
      const margin = addDays(l.expiry, -s.marginDays);
      const finish: string = next !== null && next < margin ? next : margin;
      const start: string = addDays(finish, -Math.ceil(monthsToUse(l, s) * MONTH));
      next = start;
      out.push({ lotId: l.id, kind: "consume", expiry: l.expiry, daysLeft: diffDays(today, l.expiry), start, due: start <= today, tooMany: tooMany[i] });
    }
  }
  return out.sort((a, b) => (a.expiry < b.expiry ? -1 : a.expiry > b.expiry ? 1 : a.lotId < b.lotId ? -1 : 1));
}
