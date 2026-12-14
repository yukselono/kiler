/**
 * Ayarlar ekranının veri işlemleri (SPEC §11.8): hane bilgileri ve mevsim tarihleri (§8.3), katsayı üstüne
 * yazımları (§6), kişisel bildirim ayarları (§7.3), konum QR token'ı ve donma testi (§8.1), cihazlar (§6.5),
 * haneyi silme (§16).
 *
 * Next.js'e ve öneri motoruna bağlı değildir (testler doğrudan çalıştırır); yetki kontrolü ve hedeflerin yeniden
 * hesaplanması sunucu işlemlerinde yapılır.
 */
import { and, asc, count, eq, gt, inArray, isNull, notInArray } from "drizzle-orm";
import { z } from "zod";
import { findProvince } from "@/data/provinces.tr";
import { daysInMonth } from "@/lib/dates";
import type { Db } from "@/lib/db/client";
import { check, device, household, invite, location, lot, membership, person, pet } from "@/lib/db/schema";
import type { Params, ParamsOverride } from "@/lib/engine/params";
import type { NotifySettings } from "@/lib/notify";
import { homeSchema } from "@/lib/schemas";
import { safeName } from "@/lib/security/names";

/* ------------------------------------------------------------------ */
/* Mevsim tarihleri ('MM-DD')                                          */
/* ------------------------------------------------------------------ */

export interface MonthDay {
  month: number;
  day: number;
}

export const DEFAULT_WINTER_START = "10-15";
export const DEFAULT_SUMMER_START = "05-15";

export function parseMonthDay(mmdd: string | null | undefined, fallback: string): MonthDay {
  const m = /^(\d{1,2})-(\d{1,2})$/.exec(mmdd ?? "") ?? /^(\d{1,2})-(\d{1,2})$/.exec(fallback);
  if (!m) return { month: 1, day: 1 };
  return { month: Number(m[1]), day: Number(m[2]) };
}

export function formatMonthDay({ month, day }: MonthDay): string {
  return `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Artık yıl da kabul edilir (29 Şubat); artık olmayan yıllarda ayın son gününe sabitlenir. */
export const monthDaySchema = z
  .object({
    month: z.number().int().min(1, "Ay seçin.").max(12, "Ay seçin."),
    day: z.number().int().min(1, "Gün seçin.").max(31, "Gün seçin."),
  })
  .refine((v) => v.day <= daysInMonth(2024, v.month), "Seçilen ayda bu gün yok.");

/* ------------------------------------------------------------------ */
/* Hane bilgileri                                                      */
/* ------------------------------------------------------------------ */

export const householdSettingsSchema = z
  .object({
    householdId: z.string().uuid(),
    name: safeName(60, { requiredMessage: "Hane adı gerekli.", label: "Hane adı" }),
    city: z
      .string()
      .trim()
      .max(60, "İl / ilçe en fazla 60 karakter.")
      .nullish()
      .transform((s) => (s ? s : null)),
    home: homeSchema,
    winterStart: monthDaySchema,
    summerStart: monthDaySchema,
  })
  .refine((v) => formatMonthDay(v.summerStart) < formatMonthDay(v.winterStart), {
    message: "Yaz hazırlığı tarihi, aynı yıl içinde kış hazırlığı tarihinden önce olmalı.",
    path: ["summerStart"],
  });
export type HouseholdSettingsInput = z.input<typeof householdSettingsSchema>;
export type HouseholdSettings = z.output<typeof householdSettingsSchema>;

export async function updateHouseholdSettings(db: Db, householdId: string, data: HouseholdSettings) {
  // Hava tahmini için yaklaşık konum: ilin merkezi (il bulunamazsa konum silinir).
  const province = findProvince(data.city);
  await db
    .update(household)
    .set({
      name: data.name,
      city: data.city,
      lat: province?.lat ?? null,
      lon: province?.lon ?? null,
      ...data.home,
      seasonWinterStart: formatMonthDay(data.winterStart),
      seasonSummerStart: formatMonthDay(data.summerStart),
    })
    .where(eq(household.id, householdId));
}

/* ------------------------------------------------------------------ */
/* Katsayılar: varsayılandan farkı saklama                             */
/* ------------------------------------------------------------------ */

export { buildParamsOverride, diffParams, type ParamEdits, type ParamValue, setParamAtPath } from "@/components/settings/param-fields";

export async function saveHouseholdParams(db: Db, householdId: string, override: ParamsOverride) {
  await db.update(household).set({ params: override }).where(eq(household.id, householdId));
}

/* ------------------------------------------------------------------ */
/* Bildirim ayarları (kişisel, üyelik başına)                          */
/* ------------------------------------------------------------------ */

const hour = z.number().int().min(0, "Saat 0–23 olmalı.").max(23, "Saat 0–23 olmalı.");

export const notifySettingsSchema = z.object({
  instant: z.boolean(),
  digest: z.boolean(),
  digestDay: z.number().int().min(0).max(6),
  digestHour: hour,
  quietStart: hour,
  quietEnd: hour,
  unsubscribed: z.boolean(),
  push: z.boolean().default(true),
  quake: z.boolean().default(true),
}) satisfies z.ZodType<NotifySettings>;

export async function updateMemberNotify(db: Db, householdId: string, userId: string, settings: NotifySettings) {
  const rows = await db
    .update(membership)
    .set({ notify: settings })
    .where(and(eq(membership.householdId, householdId), eq(membership.userId, userId)))
    .returning({ userId: membership.userId });
  if (rows.length === 0) throw new Error("Üyelik bulunamadı.");
}

/* ------------------------------------------------------------------ */
/* Konumlar                                                            */
/* ------------------------------------------------------------------ */

/** Tüketilmiş, atılmış ya da bağışlanmış lotlar konumda sayılmaz. */
const GONE_LOT_STATUSES = ["consumed", "discarded", "donated"] as const;

export interface LocationWithStats {
  location: typeof location.$inferSelect;
  activeLots: number;
  freezeTestPending: boolean;
}

export async function listLocationsWithStats(db: Db, householdId: string): Promise<LocationWithStats[]> {
  const [rows, lotCounts, freezeChecks] = await Promise.all([
    db
      .select()
      .from(location)
      .where(eq(location.householdId, householdId))
      .orderBy(asc(location.sort), asc(location.createdAt)),
    db
      .select({ locationId: lot.locationId, n: count() })
      .from(lot)
      .where(and(eq(lot.householdId, householdId), notInArray(lot.status, [...GONE_LOT_STATUSES])))
      .groupBy(lot.locationId),
    db
      .select({ locationId: check.locationId })
      .from(check)
      .where(and(eq(check.householdId, householdId), eq(check.kind, "freeze_test"))),
  ]);
  const lotsBy = new Map(lotCounts.map((r) => [r.locationId, r.n]));
  const freezeBy = new Set(freezeChecks.map((r) => r.locationId));
  return rows.map((l) => ({
    location: l,
    activeLots: lotsBy.get(l.id) ?? 0,
    freezeTestPending: freezeBy.has(l.id),
  }));
}

export async function getLocation(db: Db, householdId: string, locationId: string) {
  const [row] = await db
    .select()
    .from(location)
    .where(and(eq(location.id, locationId), eq(location.householdId, householdId)));
  return row ?? null;
}

/** Etiket yazdırma sırası: kayıtlı sıra; `ids` verilirse yalnızca o konumlar. */
export async function locationsForLabels(db: Db, householdId: string, ids?: string[]) {
  const where = ids?.length
    ? and(eq(location.householdId, householdId), inArray(location.id, ids))
    : eq(location.householdId, householdId);
  return db
    .select({ id: location.id, name: location.name, qrToken: location.qrToken })
    .from(location)
    .where(where)
    .orderBy(asc(location.sort), asc(location.createdAt));
}

/** QR'ı yeniler: eski etiket artık hiçbir konumu açmaz. */
export async function rotateLocationQrToken(db: Db, householdId: string, locationId: string, token: string) {
  const rows = await db
    .update(location)
    .set({ qrToken: token })
    .where(and(eq(location.id, locationId), eq(location.householdId, householdId)))
    .returning({ id: location.id });
  if (rows.length === 0) throw new Error("Konum bulunamadı.");
}

/** Donma testinde su dondu → bu sıcaklık varsayılır. */
export const FREEZE_TEST_FROZE_C = -1;
/** Donma testinde su donmadı → bu sıcaklık varsayılır. */
export const FREEZE_TEST_NOT_FROZEN_C = 1;

/**
 * Donma testi sonucu → kışın en düşük sıcaklık (SPEC §8.1).
 * Dondu: −1 °C (daha soğuk bir değer zaten girildiyse o kalır). Donmadı: +1 °C (0'ın üstünde bir değer girildiyse o kalır).
 */
export function winterMinFromFreezeTest(current: number | null | undefined, froze: boolean): number {
  if (froze) return current != null && current < FREEZE_TEST_FROZE_C ? current : FREEZE_TEST_FROZE_C;
  return current != null && current > 0 ? current : FREEZE_TEST_NOT_FROZEN_C;
}

/* ------------------------------------------------------------------ */
/* Pilli cihazlar                                                      */
/* ------------------------------------------------------------------ */

export const BATTERY_TYPES = ["AA", "AAA", "18650", "USB", "builtin"] as const;

export const deviceSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, "Cihaz adı gerekli.").max(60, "Cihaz adı en fazla 60 karakter."),
  batteryType: z.enum(BATTERY_TYPES, { error: "Pil tipini seçin." }),
  batteryCount: z
    .number({ error: "Pil adedini girin." })
    .int("Pil adedi tam sayı olmalı.")
    .min(1, "En az 1 pil.")
    .max(48, "En fazla 48 pil."),
  runtimeHours: z
    .number({ error: "Çalışma süresini girin." })
    .positive("Çalışma süresi 0'dan büyük olmalı.")
    .max(10_000, "Çalışma süresi çok büyük."),
  dailyUseHours: z
    .number({ error: "Günlük kullanımı girin." })
    .min(0, "Günlük kullanım negatif olamaz.")
    .max(24, "Günde en fazla 24 saat."),
});
export type DeviceInput = z.input<typeof deviceSchema>;
export type DeviceData = z.output<typeof deviceSchema>;

/** Yetişkin yaşı (öneri motoruyla aynı: 18). */
export const ADULT_MIN_YEARS = 18;

/**
 * Katsayılardaki varsayılan cihazları gerçek cihaz satırlarına açar ("yetişkin başına" → yetişkin sayısı kadar).
 * Öneri motoruyla aynı sayılar kullanılır: eklenince pil hedefi değişmez, kullanıcı oradan düzenlemeye başlar.
 */
export function defaultDeviceRows(params: Params, adults: number): Omit<DeviceData, "id">[] {
  const out: Omit<DeviceData, "id">[] = [];
  for (const d of params.energy.defaultDevices) {
    const n = d.per === "adult" ? adults : d.per;
    for (let i = 1; i <= n; i++) {
      out.push({
        name: n > 1 ? `${d.name} ${i}` : d.name,
        batteryType: d.batteryType,
        batteryCount: d.batteryCount,
        runtimeHours: d.runtimeHours,
        dailyUseHours: d.dailyUseHours,
      });
    }
  }
  return out;
}

export async function insertDevices(db: Db, householdId: string, rows: Omit<DeviceData, "id">[]) {
  if (rows.length === 0) return;
  await db.insert(device).values(rows.map((r) => ({ ...r, householdId })));
}

/* ------------------------------------------------------------------ */
/* Listeler                                                            */
/* ------------------------------------------------------------------ */

export async function listPeople(db: Db, householdId: string) {
  return db
    .select()
    .from(person)
    .where(eq(person.householdId, householdId))
    .orderBy(asc(person.sort), asc(person.createdAt));
}

export async function listPets(db: Db, householdId: string) {
  return db.select().from(pet).where(eq(pet.householdId, householdId)).orderBy(asc(pet.createdAt));
}

export async function listDevices(db: Db, householdId: string) {
  return db.select().from(device).where(eq(device.householdId, householdId)).orderBy(asc(device.createdAt));
}

const OWNED_TABLES = { person, pet, device, location } as const;

/** Kayıt bu haneye mi ait? (Güncellemeden önce: başka hanenin kaydı ya da silinmiş kayıt.) */
export async function ownsEntity(
  db: Db,
  kind: keyof typeof OWNED_TABLES,
  householdId: string,
  id: string,
): Promise<boolean> {
  // Tüm tablolarda `id` ve `household_id` (uuid) sütunları var.
  const t = OWNED_TABLES[kind] as typeof person;
  const rows = await db
    .select({ id: t.id })
    .from(t)
    .where(and(eq(t.id, id), eq(t.householdId, householdId)));
  return rows.length > 0;
}

export async function countPeople(db: Db, householdId: string): Promise<number> {
  return db.$count(person, eq(person.householdId, householdId));
}

/* ------------------------------------------------------------------ */
/* Özet ve silme                                                       */
/* ------------------------------------------------------------------ */

export interface SettingsSummary {
  people: number;
  pets: number;
  locations: number;
  devices: number;
  members: number;
  pendingInvites: number;
}

export async function getSettingsSummary(db: Db, householdId: string, now: Date = new Date()): Promise<SettingsSummary> {
  const [people, pets, locations, devices, members, pendingInvites] = await Promise.all([
    db.$count(person, eq(person.householdId, householdId)),
    db.$count(pet, eq(pet.householdId, householdId)),
    db.$count(location, eq(location.householdId, householdId)),
    db.$count(device, eq(device.householdId, householdId)),
    db.$count(membership, eq(membership.householdId, householdId)),
    db.$count(
      invite,
      and(eq(invite.householdId, householdId), isNull(invite.acceptedAt), gt(invite.expiresAt, now)),
    ),
  ]);
  return { people, pets, locations, devices, members, pendingInvites };
}

/** Kullanıcının (kalan) ilk üyeliği: haneden ayrılınca ya da hane silinince etkin hane olur. */
export async function firstMembershipHousehold(db: Db, userId: string): Promise<string | null> {
  const [row] = await db
    .select({ householdId: membership.householdId })
    .from(membership)
    .where(eq(membership.userId, userId))
    .orderBy(asc(membership.createdAt))
    .limit(1);
  return row?.householdId ?? null;
}

/** Ad karşılaştırması: baştaki/sondaki boşluk ve büyük/küçük harf (Türkçe) önemsiz. */
export function householdNameMatches(typed: string, name: string): boolean {
  const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLocaleLowerCase("tr-TR");
  return norm(typed) !== "" && norm(typed) === norm(name);
}

/**
 * Haneyi ve tüm verisini kalıcı olarak siler (kişiler, konumlar, lotlar, planlar, uyarılar, üyelikler, davetler…).
 * Lotlar önce silinir: lot → katalog kalemi bağı RESTRICT'tir ve haneye özel katalog kalemleri de silinecektir.
 */
export async function deleteHousehold(db: Db, householdId: string) {
  await db.transaction(async (tx) => {
    await tx.delete(lot).where(eq(lot.householdId, householdId));
    await tx.delete(household).where(eq(household.id, householdId));
  });
}
