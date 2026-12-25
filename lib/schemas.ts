/**
 * Formlar ve sunucu işlemleri için ortak doğrulama şemaları (zod).
 * İstemci ve sunucu aynı şemayı kullanır.
 */
import { z } from "zod";
import { isValidIso } from "@/lib/dates";
import { DIAPER_SIZES, DIET_NOTE_MAX } from "@/lib/person-fields";
import { COUNTRY_CODES } from "@/lib/risk/countries";
import { RISK_KEYS } from "@/lib/risk/risks";
import { safeName } from "@/lib/security/names";

export const isoDate = z.string().refine((s) => isValidIso(s), "Geçerli bir tarih girin (YYYY-AA-GG).");
export const optionalIsoDate = z
  .string()
  .nullish()
  .transform((s) => (s ? s : null))
  .refine((s) => s === null || isValidIso(s), "Geçerli bir tarih girin.");

const trimmed = (max: number) => z.string().trim().max(max);

export const outageSchema = z.enum(["power", "water", "gas", "comms"]);

export const homeSchema = z.object({
  floor: z.enum(["ground", "mid", "top"]),
  hasBoosterPump: z.boolean(),
  heating: z.enum(["combi", "central", "electric", "stove"]),
  cooking: z.enum(["gas", "electric", "induction"]),
  balcony: z.enum(["none", "open", "closed"]),
  hasCar: z.boolean(),
});

export const personSchema = z.object({
  /** İstemci anahtarı (emzirme bağlantısı için) ya da var olan kişinin kimliği */
  key: z.string().min(1),
  id: z.string().uuid().optional(),
  nickname: trimmed(40).min(1, "Takma ad gerekli."),
  birthDate: isoDate,
  birthPrecision: z.enum(["day", "month", "year"]).default("month"),
  sex: z.enum(["female", "male", "unspecified"]).default("unspecified"),
  activity: z.enum(["sedentary", "moderate", "active"]).default("sedentary"),
  pregnancyDue: optionalIsoDate,
  breastfeedingForKey: z.string().nullish(),
  infantFeeding: z.enum(["breast", "formula", "mixed"]).nullish(),
  formulaMlPerDay: z.number().int().min(0).max(3000).nullish(),
  usesDiapers: z.boolean().default(false),
  diaperSize: z.enum(DIAPER_SIZES, { error: "Bez bedenini listeden seçin." }).nullish(),
  dietFlags: z.array(trimmed(30)).max(10).default([]),
  /** Alerji / beslenme notu (sağlık bilgisi: hanenin açık rızası olmadan kaydedilmez) */
  dietNote: z
    .string()
    .trim()
    .max(DIET_NOTE_MAX, `Alerji / beslenme notu en fazla ${DIET_NOTE_MAX} karakter olabilir.`)
    .nullish()
    .transform((s) => (s ? s : null)),
  hasRegularMeds: z.boolean().default(false),
  medsPlanDiscussed: z.boolean().default(false),
  complementaryFoodApproved: z.boolean().default(false),
});
export type PersonForm = z.input<typeof personSchema>;

export const petSchema = z.object({
  id: z.string().uuid().optional(),
  name: trimmed(40).default(""),
  species: trimmed(30).min(1, "Tür gerekli."),
  weightKg: z.number().min(0).max(200).nullish(),
  foodGPerDay: z.number().min(0).max(5000).default(0),
  waterLPerDay: z.number().min(0).max(50).default(0),
});
export type PetForm = z.input<typeof petSchema>;

export const planSchema = z.object({
  id: z.string().uuid().optional(),
  name: trimmed(60).optional(),
  days: z.number().int().min(1, "En az 1 gün.").max(730, "En fazla 2 yıl."),
  outages: z.array(outageSchema).default([]),
  evacuation: z.boolean().default(false),
  seasonMode: z.enum(["auto", "both"]).default("auto"),
  campStove: z.boolean().default(true),
  active: z.boolean().default(true),
  /** Seçilen riskler (SPEC §5.23); null: genel plan. Verilmezse kayıtlı seçim değişmez. */
  risks: z.partialRecord(z.enum(RISK_KEYS), z.enum(["auto", "low", "mid", "high"])).nullish(),
});
export type PlanForm = z.input<typeof planSchema>;

export const locationSchema = z.object({
  id: z.string().uuid().optional(),
  name: safeName(60, { requiredMessage: "Konum adı gerekli.", label: "Konum adı" }),
  heated: z.boolean().default(true),
  winterMinC: z.number().min(-50).max(40).nullish(),
  summerMaxC: z.number().min(-10).max(80).nullish(),
  sunlight: z.boolean().default(false),
  humidity: z.enum(["normal", "humid"]).default("normal"),
  floorLevelOpen: z.boolean().default(false),
  childLock: z.boolean().default(false),
  isHigh: z.boolean().default(false),
});
export type LocationForm = z.input<typeof locationSchema>;

/** Hanenin yeri: risk düzeyleri ve hava uyarıları için. Açık adres istenmez. */
export const placeSchema = z.object({
  country: z.enum(COUNTRY_CODES, { error: "Ülke geçersiz." }).default("TR"),
  city: trimmed(60).nullish().transform((s) => s || null),
  district: trimmed(60).nullish().transform((s) => s || null),
});
export type PlaceForm = z.input<typeof placeSchema>;

export const onboardingSchema = z.object({
  name: safeName(60, { requiredMessage: "Hane adı gerekli.", label: "Hane adı" }),
  ...placeSchema.shape,
  people: z.array(personSchema).min(1, "En az bir kişi ekleyin.").max(20),
  pets: z.array(petSchema).max(20).default([]),
  home: homeSchema,
  locations: z.array(locationSchema).max(30).default([]),
  plan: planSchema,
  createBagPlan: z.boolean().default(true),
  /** Sağlık bilgileri için açık rıza (verilmezse kişilerin sağlık alanları kaydedilmez) */
  healthConsent: z.boolean().default(false),
});
export type OnboardingInput = z.input<typeof onboardingSchema>;
export type OnboardingData = z.output<typeof onboardingSchema>;
