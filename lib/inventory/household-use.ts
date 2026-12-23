/**
 * Evin tüketimi, yetişkin eşdeğeriyle ve tarihe göre (saf; SPEC §5.21). Yaş, hamilelik, emzirme ve bebek katsayıları ihtiyaç
 * motorununkiyle aynıdır (kalori ve su tablosu, mama tozu, ek gıda öğünü; Katsayılar'dan değişir).
 */
import { addDays, maxIso } from "@/lib/dates";
import {
  ageMonthsAt,
  ageYearsAt,
  breastfeedingExtraKcal,
  drinkingWaterLines,
  EARLY_INFANT_MAX_MONTHS,
  formulaMlPerDay,
  INFANT_MAX_MONTHS,
  isAdult,
  isFormulaFed,
  kcalBand,
  pregnancyExtraKcal,
} from "@/lib/engine/needs";
import type { Params } from "@/lib/engine/params";
import { petFoodKind } from "@/lib/engine/rules/pets";
import type { PersonInput } from "@/lib/engine/types";
import { BASE_PEOPLE, type Diet } from "./use-rate";

/** Ev yemeğine geçiş: 12 aydan önce mama ve ek gıda, 12–24 ayda yetişkinin yaklaşık %40'ı (motorun tablosu 2 yaşta başlar) */
const TABLE_FOOD_MONTHS = 12;
const TODDLER_SHARE = 0.4;
const ADULT_REFERENCE_YEARS = 30;
/** Tahmin: 1–17 yaş yetişkinden çok süt içer; çay ve kahve 12 yaşında başlar, 18'e kadar yarımdır */
const CHILD_MILK_SHARE = 1.5;
const TEA_MIN_YEARS = 12;
const TEEN_TEA_SHARE = 0.5;
/** Tahmini tarihten bu kadar gün önce doğup kişi olarak girilen bebek, beklenen bebektir (iki kez sayılmaz) */
const EARLY_BIRTH_DAYS = 120;
/** Tahmini tarih geçti ama bebek henüz girilmedi: bu süre boyunca doğmuş sayılır */
const UNREGISTERED_DAYS = 60;
/** Evde o ürünü tüketen yoksa (ör. yalnızca çocuklar ve çay) süre sonsuza gitmesin */
const MIN_EATERS = 0.25;

export type UsePerson = { id?: string } & Pick<PersonInput, "birthDate" | "infantFeeding" | "formulaMlPerDay" | "pregnancyDue" | "breastfeedingForPersonId">;
export interface UsePet {
  species: string;
  foodGPerDay: number;
}

export interface DayUse {
  /** Kilerden yiyenler, yetişkin eşdeğeri; kişi girilmemişse iki yetişkin */
  eaters: Record<Diet, number>;
  /** Su içenler, yetişkin eşdeğeri (mama suyu ve emzirme eki dahil) */
  drinkers: number;
  /** Bebeklerin günlük mama tozu (g) */
  formulaGPerDay: number;
  /** Bebeklerin günlük ek gıda kavanozu (6–24 ay) */
  jarsPerDay: number;
}

export interface HouseholdUse {
  /** O günkü tüketim: çocuklar büyür, hamilelik ve emzirme biter. Geçmiş gün bugün sayılır. */
  at: (iso: string) => DayUse;
  /** Bugün mama yiyen / 24 aydan küçük ya da doğacak bebek var mı: yoksa tablo hızı geçerlidir */
  hasFormulaBaby: boolean;
  hasBaby: boolean;
  /** Kayıtlı hayvanların günlük kuru maması (g), kalem slug'ına göre */
  petFoodGPerDay: Record<string, number>;
}

type UseParams = Pick<Params, "food" | "water">;

const PET_SLUG = { cat: "kedi-mamasi-kuru", dog: "kopek-mamasi-kuru", other: "evcil-hayvan-mamasi" } as const;

export function householdUse(people: readonly UsePerson[], today: string, useParams: UseParams, pets: readonly UsePet[] = []): HouseholdUse {
  const params = useParams as Params;
  const inputs: PersonInput[] = people.map((p, i) => ({ ...p, id: p.id ?? String(i), nickname: "", sex: "unspecified" }));
  // Doğacak bebekler: tahmini doğum gününden sonra hesaba girer. Beslenmesi bilinmediği için anne sütü varsayılır.
  const expected = inputs.flatMap((parent): { parentId: string; baby: PersonInput }[] => {
    const due = parent.pregnancyDue;
    if (!due || due < addDays(today, -UNREGISTERED_DAYS)) return [];
    if (inputs.some((p) => p.birthDate >= addDays(due, -EARLY_BIRTH_DAYS))) return [];
    return [{ parentId: parent.id, baby: { id: `dogacak-${parent.id}`, nickname: "", sex: "unspecified", birthDate: due, infantFeeding: "breast" } }];
  });
  /** O gün evde olanlar; doğan bebeği annesi emzirir */
  const peopleOn = (on: string): PersonInput[] => {
    const born = expected.filter((e) => e.baby.birthDate <= on);
    if (!born.length) return inputs;
    return [
      ...inputs.map((p) => {
        const own = born.find((e) => e.parentId === p.id);
        return own ? { ...p, breastfeedingForPersonId: own.baby.id } : p;
      }),
      ...born.map((e) => e.baby),
    ];
  };
  const mean = (years: number) => {
    const band = kcalBand(params.food.kcalTable, years);
    return band ? (band.female + band.male) / 2 : 0;
  };
  const adultKcal = mean(ADULT_REFERENCE_YEARS);

  const shares = (p: PersonInput, on: string, all: PersonInput[]): Record<Diet, number> => {
    const months = ageMonthsAt(p, on);
    if (months < TABLE_FOOD_MONTHS) return { meal: 0, milk: 0, tea: 0, salt: 0 };
    if (isAdult(p, on)) {
      const extra = pregnancyExtraKcal(p, on, params).kcal + breastfeedingExtraKcal(p, all, on, params).kcal;
      const meal = 1 + (adultKcal > 0 ? extra / adultKcal : 0);
      return { meal, milk: meal, tea: 1, salt: 1 };
    }
    if (months < INFANT_MAX_MONTHS) return { meal: TODDLER_SHARE, milk: CHILD_MILK_SHARE, tea: 0, salt: 0 };
    const years = ageYearsAt(p, on);
    const meal = adultKcal > 0 ? mean(years) / adultKcal : 1;
    return { meal, milk: CHILD_MILK_SHARE, tea: years >= TEA_MIN_YEARS ? TEEN_TEA_SHARE : 0, salt: meal };
  };

  const compute = (on: string): DayUse => {
    const all = peopleOn(on);
    const sum = (f: (p: PersonInput) => number) => all.reduce((t, p) => t + f(p), 0);
    const each = all.map((p) => shares(p, on, all));
    const eaters = (diet: Diet) => (inputs.length ? Math.max(MIN_EATERS, each.reduce((t, s) => t + s[diet], 0)) : BASE_PEOPLE);
    // Emzirme eki bebek 24 aylık olunca biter (motor bugüne bakar, burada ileri tarihler de hesaplanır)
    const nursing = (p: PersonInput) => {
      const baby = all.find((b) => b.id === p.breastfeedingForPersonId);
      return !!baby && ageMonthsAt(baby, on) < INFANT_MAX_MONTHS;
    };
    const litres = sum((p) =>
      drinkingWaterLines(nursing(p) ? p : { ...p, breastfeedingForPersonId: null }, on, params).reduce((t, l) => t + l.value, 0),
    );
    const infant = (p: PersonInput) => ageMonthsAt(p, on) < INFANT_MAX_MONTHS;
    return {
      eaters: { meal: eaters("meal"), milk: eaters("milk"), tea: eaters("tea"), salt: eaters("salt") },
      drinkers: inputs.length && params.water.adultLPerDay > 0 ? Math.max(MIN_EATERS, litres / params.water.adultLPerDay) : BASE_PEOPLE,
      formulaGPerDay: sum((p) => (infant(p) && isFormulaFed(p) ? formulaMlPerDay(p, params) * params.food.formulaPowderGPerMl : 0)),
      jarsPerDay: sum((p) => (infant(p) && ageMonthsAt(p, on) >= EARLY_INFANT_MAX_MONTHS ? params.food.complementaryMealsPerDay : 0)),
    };
  };

  const cache = new Map<string, DayUse>();
  const at = (iso: string): DayUse => {
    const on = maxIso(iso, today);
    let use = cache.get(on);
    if (!use) cache.set(on, (use = compute(on)));
    return use;
  };

  const petFoodGPerDay: Record<string, number> = {};
  for (const p of pets) {
    if (!(p.foodGPerDay > 0)) continue;
    const slug = PET_SLUG[petFoodKind(p.species)];
    petFoodGPerDay[slug] = (petFoodGPerDay[slug] ?? 0) + p.foodGPerDay;
  }

  return {
    at,
    hasFormulaBaby: at(today).formulaGPerDay > 0,
    hasBaby: params.food.complementaryMealsPerDay > 0 && (expected.length > 0 || inputs.some((p) => ageMonthsAt(p, today) < INFANT_MAX_MONTHS)),
    petFoodGPerDay,
  };
}
