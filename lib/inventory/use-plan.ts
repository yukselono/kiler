/**
 * Tüketim planı (saf; SPEC §5.21): tarihi olan her lot için "ne zaman tüketmeye başlamalı?".
 *
 * Tüketilen ürün (STT/TETT): bitiş hedefi = son tarih − pay (varsayılan 30 gün); başlangıç = bitişten geriye, miktar bitene kadar.
 * Tüketim ay ay yürütülür: çocuklar büyüdükçe hız değişir (`household-use.ts`). Aynı üründen birden çok lot varsa ilk giren ilk
 * çıkar: sondan başa hesaplanır, sonraki lotun başlangıcı öncekinin en geç bitişidir.
 * Hız ürüne göre tahmindir (`use-rate.ts`); hane kendi hızını girdiyse o geçerlidir (`rates`).
 * Değiştirilen ürün (ilaç, pil, filtre): miktardan bağımsız, son tarihten REPLACE_DAYS önce yenisi alınır.
 */
import { addDays, addMonths, diffDays } from "@/lib/dates";
import { convertUnit, isCountUnit } from "@/lib/engine/units";
import type { DateType } from "@/lib/engine/types";
import type { HouseholdUse } from "./household-use";
import { BASE_PEOPLE, BASE_RATE, monthlyPace, paceKey, scalesWithPeople } from "./use-rate";

export const REPLACE_DAYS = 60;
const MONTH = 30;
/** İçme suyu kendi hızıyla: yetişkin başı günde 1,5 L; adetle girilmişse 5 L'lik ambalaj varsayılır */
const WATER_L_PER_PERSON_DAY = 1.5;
const WATER_PACK_L = 5;
/** Kaloriyle girilen stokta paket kalorisi bilinmiyorsa */
const KCAL_PER_PACK = 500;
const MAX_BACK_DAYS = 3650;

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
  use: HouseholdUse;
  /** Varsayılan kutu mama (g) */
  formulaBoxG: number;
  /** Hanenin girdiği hızlar: `paceKey` → ayda kaç birim (`lotPaceOf().unit`); kişi sayısı ve genel hızla ölçeklenmez */
  rates?: Readonly<Record<string, number>>;
}

/** Bir lotun tüketim hızı, ekranda da kullanılan birimle */
export interface LotPace {
  /** Lotun miktarı, `unit` cinsinden */
  total: number;
  unit: string;
  /** O gün tüketilen miktar */
  perDay: (iso: string) => number;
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

/** Lotun miktarı ve tahmini hızı (hanenin girdiği hız hariç) */
export function estimatedPace(l: UseLot, s: UseSettings): LotPace {
  const grams = convertUnit(l.quantity, l.unit, "g");
  const litres = convertUnit(l.quantity, l.unit, "L");
  if (l.category === "Su") {
    return { total: litres ?? l.quantity * WATER_PACK_L, unit: "L", perDay: (d) => s.use.at(d).drinkers * WATER_L_PER_PERSON_DAY };
  }
  // Bebeğin ve hayvanın kendi ihtiyacı biliniyorsa tablo yerine o kullanılır
  if (l.slug === "bebek-mamasi" && s.use.hasFormulaBaby) {
    return { total: grams !== null ? grams / s.formulaBoxG : l.quantity, unit: "kutu", perDay: (d) => s.use.at(d).formulaGPerDay / s.formulaBoxG };
  }
  if (l.slug === "ek-gida-kavanoz" && s.use.hasBaby && isCountUnit(l.unit)) {
    return { total: l.quantity, unit: l.unit, perDay: (d) => s.use.at(d).jarsPerDay };
  }
  const petG = s.use.petFoodGPerDay[l.slug];
  if (petG && grams !== null) return { total: grams / 1000, unit: "kg", perDay: () => petG / 1000 };

  const kcal = convertUnit(l.quantity, l.unit, "kcal");
  const [total, unit] =
    kcal !== null
      ? [kcal / (l.kcalPerPack && l.kcalPerPack > 0 ? l.kcalPerPack : KCAL_PER_PACK), "paket"]
      : litres !== null
        ? [litres, "L"]
        : grams !== null
          ? [grams / 1000, "kg"]
          : [l.quantity, l.unit];
  const { rate, diet } = monthlyPace(l.slug, l.name);
  const base = (rate * Math.max(0.05, s.packsPerMonth / BASE_RATE)) / MONTH;
  const scales = scalesWithPeople(l.slug, l.category);
  return { total, unit, perDay: (d) => base * (scales ? s.use.at(d).eaters[diet] / BASE_PEOPLE : 1) };
}

/** Hanenin girdiği hız varsa o, yoksa tahmin */
export function lotPaceOf(l: UseLot, s: UseSettings): LotPace & { custom: boolean } {
  const pace = estimatedPace(l, s);
  const own = s.rates?.[paceKey(l.slug, l.name, pace.unit)];
  return own && own > 0 ? { ...pace, perDay: () => own / MONTH, custom: true } : { ...pace, custom: false };
}

const EPS = 1e-6;

/** Bugünden sayılan `from`. günde başlayan tüketim kaçıncı günde biter; `horizon` gününe kadar bitmezse null */
function finishDay(p: LotPace, from: number, horizon: number, today: string): number | null {
  let left = p.total;
  let day = from;
  while (day < horizon) {
    const date = addDays(today, Math.floor(day));
    const monthEnd = diffDays(today, addMonths(`${date.slice(0, 7)}-01`, 1));
    const rate = p.perDay(date);
    const until = Math.min(monthEnd, horizon);
    if (rate > 0 && left <= rate * (until - day) + EPS) return day + left / rate;
    left -= rate * (until - day);
    day = until;
  }
  return null;
}

/** `finish` gününde bitmesi için en geç başlangıç */
function latestStart(p: LotPace, finish: string, today: string): string {
  let left = p.total;
  let end = finish;
  while (end > today) {
    const last = addDays(end, -1);
    const monthStart = `${last.slice(0, 7)}-01`;
    const start = monthStart > today ? monthStart : today;
    const days = diffDays(start, end);
    const rate = p.perDay(start);
    if (rate > 0 && left <= rate * days + EPS) return addDays(end, -Math.ceil(left / rate - EPS));
    left -= rate * days;
    end = start;
  }
  // Bugünden önce başlanmış olmalıydı: bugünkü hızla geriye
  const rate = p.perDay(today);
  return rate > 0 ? addDays(end, -Math.min(MAX_BACK_DAYS, Math.ceil(left / rate - EPS))) : end;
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
    const key = paceKey(l.slug, l.name);
    groups.set(key, [...(groups.get(key) ?? []), { ...l, expiry: l.expiry }]);
  }
  for (const group of groups.values()) {
    group.sort((a, b) => (a.expiry < b.expiry ? -1 : a.expiry > b.expiry ? 1 : a.id < b.id ? -1 : 1));
    // İleri: bu hızla yetişir mi?
    const paces = group.map((l) => lotPaceOf(l, s));
    let day = 0;
    const tooMany = group.map((l, k) => {
      const horizon = diffDays(today, l.expiry) + 1;
      // Bir lot kendi tarihine yetişmezse kalanı atılmış sayılır, sıradaki o günden başlar
      const end = finishDay(paces[k], day, horizon, today);
      day = Math.max(day, end ?? horizon - 1);
      return end === null;
    });
    // Geri: en geç başlangıç
    let next: string | null = null;
    for (let i = group.length - 1; i >= 0; i--) {
      const l = group[i];
      const margin = addDays(l.expiry, -s.marginDays);
      const finish: string = next !== null && next < margin ? next : margin;
      const start: string = latestStart(paces[i], finish, today);
      next = start;
      out.push({ lotId: l.id, kind: "consume", expiry: l.expiry, daysLeft: diffDays(today, l.expiry), start, due: start <= today, tooMany: tooMany[i] });
    }
  }
  return out.sort((a, b) => (a.expiry < b.expiry ? -1 : a.expiry > b.expiry ? 1 : a.lotId < b.lotId ? -1 : 1));
}
