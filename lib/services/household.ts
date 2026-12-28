/**
 * Hane yaşam döngüsü: oluşturma (karşılama sihirbazı), kişi/evcil hayvan/konum/plan/cihaz kayıtları.
 * Yetki kontrolü burada değil, sunucu işlemlerinde yapılır (lib/dal.ts → assertMember).
 */
import { randomBytes } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { findProvince } from "@/data/provinces.tr";
import { annualDate, normalizeTr, parseIso } from "@/lib/dates";
import type { Db } from "@/lib/db/client";
import { check, device, household, location, membership, person, pet, plan } from "@/lib/db/schema";
import { withoutHealthData } from "@/lib/person-fields";
import type { LocationForm, OnboardingData, PersonForm, PetForm, PlanForm } from "@/lib/schemas";
import { districtOptions, type Place } from "@/lib/risk/plan";
import { personSchema, petSchema, placeSchema, planSchema, locationSchema, type PlaceForm } from "@/lib/schemas";
import { hasHealthConsent } from "./consent";
import { drillCheckValues } from "./drill";
import { recomputeTargets } from "./targets";

/** Bir hanenin en çok konumu */
export const MAX_LOCATIONS = 100;

export function newQrToken() {
  return randomBytes(16).toString("base64url");
}

export function homePlanName(days: number) {
  return `Ev — ${days} gün`;
}
export const BAG_PLAN_NAME = "Acil çanta — 72 saat";

const bagPlanValues = (seasonMode: "auto" | "both") => ({
  name: BAG_PLAN_NAME,
  days: 3,
  outages: ["power", "water", "gas", "comms"],
  evacuation: true,
  seasonMode,
  campStove: false,
});

/** Donma sıcaklığı bilinmeyen ısıtılmayan konum için ilk kışın başında "donma testi" görevi. */
function freezeTestDueOn(today: string, winterStart: string) {
  const { y } = parseIso(today);
  const thisYear = annualDate(winterStart, y);
  return today <= thisYear ? thisYear : today;
}

/**
 * Hanenin yeri kaydedilirken: hava ve deprem uyarıları için ilin merkezi yaklaşık konum olur; Türkiye dışında ve il
 * bulunamazsa konum silinir. İlçe yalnızca risk verisi olan ilçeyse saklanır.
 */
export function placeValues(raw: PlaceForm) {
  const p = placeSchema.parse(raw);
  const place: Place = { country: p.country, city: p.country === "TR" ? p.city || null : null };
  const province = p.country === "TR" ? findProvince(place.city) : null;
  return {
    country: p.country,
    city: place.city ?? null,
    district: p.district && districtOptions(place).includes(p.district) ? p.district : null,
    lat: province?.lat ?? null,
    lon: province?.lon ?? null,
  };
}

export async function createHousehold(db: Db, userId: string, input: OnboardingData, today: string): Promise<string> {
  // Sağlık bilgileri yalnızca açık rızayla kaydedilir (KVKK md. 6).
  const healthConsent = input.healthConsent === true;
  const householdId = await db.transaction(async (tx) => {
    const [hh] = await tx
      .insert(household)
      .values({
        name: input.name,
        ...placeValues(input),
        ...input.home,
        ...(healthConsent ? { healthConsentAt: new Date(), healthConsentBy: userId } : {}),
      })
      .returning({ id: household.id, seasonWinterStart: household.seasonWinterStart });
    await tx.insert(membership).values({ householdId: hh.id, userId, role: "owner" });

    // Kişiler: önce ekle, sonra emzirme bağlantılarını kur.
    const keyToId = new Map<string, string>();
    for (const [i, p] of input.people.entries()) {
      const values = personValues(p);
      const [row] = await tx
        .insert(person)
        .values({ ...(healthConsent ? values : withoutHealthData(values)), householdId: hh.id, sort: i })
        .returning({ id: person.id });
      keyToId.set(p.key, row.id);
    }
    for (const p of healthConsent ? input.people : []) {
      const babyId = p.breastfeedingForKey ? keyToId.get(p.breastfeedingForKey) : undefined;
      if (babyId) {
        await tx
          .update(person)
          .set({ breastfeedingForPersonId: babyId })
          .where(eq(person.id, keyToId.get(p.key)!));
      }
    }

    if (input.pets.length) {
      await tx.insert(pet).values(input.pets.map((p) => ({ ...petValues(p), householdId: hh.id })));
    }

    for (const [i, l] of input.locations.entries()) {
      const [row] = await tx
        .insert(location)
        .values({ ...locationValues(l), householdId: hh.id, qrToken: newQrToken(), sort: i })
        .returning({ id: location.id });
      if (!l.heated && l.winterMinC == null) {
        await tx.insert(check).values({
          householdId: hh.id,
          locationId: row.id,
          kind: "freeze_test",
          intervalDays: 365,
          nextDueOn: freezeTestDueOn(today, hh.seasonWinterStart),
          note: "En soğuk gecede dolaba bir bardak su koyun; sabah donmuş mu?",
        });
      }
    }

    await tx.insert(check).values(drillCheckValues(hh.id, today));

    await tx.insert(plan).values({
      householdId: hh.id,
      name: input.plan.name || homePlanName(input.plan.days),
      days: input.plan.days,
      outages: input.plan.outages,
      evacuation: false,
      seasonMode: input.plan.seasonMode,
      campStove: input.plan.campStove,
      risks: input.plan.risks ?? null,
      sort: 0,
    });
    if (input.createBagPlan) await tx.insert(plan).values({ ...bagPlanValues(input.plan.seasonMode), householdId: hh.id, sort: 1 });
    return hh.id;
  });

  await recomputeTargets(db, householdId, { today });
  return householdId;
}

/* ------------------------------------------------------------------ */
/* Tekil kayıtlar                                                      */
/* ------------------------------------------------------------------ */

function personValues(p: ReturnType<typeof personSchema.parse>) {
  return {
    nickname: p.nickname,
    birthDate: p.birthDate,
    birthPrecision: p.birthPrecision,
    sex: p.sex,
    activity: p.activity,
    pregnancyDue: p.pregnancyDue ?? null,
    infantFeeding: p.infantFeeding ?? null,
    formulaMlPerDay: p.formulaMlPerDay ?? null,
    usesDiapers: p.usesDiapers,
    diaperSize: p.diaperSize ?? null,
    dietFlags: p.dietFlags,
    dietNote: p.dietNote ?? null,
    hasRegularMeds: p.hasRegularMeds,
    medsPlanDiscussed: p.medsPlanDiscussed,
    complementaryFoodApproved: p.complementaryFoodApproved,
  };
}

function petValues(p: ReturnType<typeof petSchema.parse>) {
  return {
    name: p.name,
    species: p.species,
    weightKg: p.weightKg ?? null,
    foodGPerDay: p.foodGPerDay,
    waterLPerDay: p.waterLPerDay,
  };
}

function locationValues(l: ReturnType<typeof locationSchema.parse>) {
  return {
    name: l.name,
    heated: l.heated,
    winterMinC: l.winterMinC ?? null,
    summerMaxC: l.summerMaxC ?? null,
    sunlight: l.sunlight,
    humidity: l.humidity,
    floorLevelOpen: l.floorLevelOpen,
    childLock: l.childLock,
    isHigh: l.isHigh,
  };
}

/**
 * Kişiyi ekler ya da günceller. Hanenin sağlık bilgisi rızası yoksa sağlık alanları (hamilelik, emzirme,
 * düzenli ilaç, alerji/beslenme notu) gelen değerden bağımsız olarak boş kaydedilir.
 */
export async function upsertPerson(db: Db, householdId: string, raw: PersonForm) {
  const p = personSchema.parse(raw);
  const consent = await hasHealthConsent(db, householdId);
  const values = consent ? personValues(p) : withoutHealthData(personValues(p));
  // Emzirme: anahtar aynı hanede bir kişi kimliği olmalı
  let breastfeedingForPersonId: string | null = null;
  if (consent && p.breastfeedingForKey) {
    const [baby] = await db
      .select({ id: person.id })
      .from(person)
      .where(and(eq(person.id, p.breastfeedingForKey), eq(person.householdId, householdId)));
    breastfeedingForPersonId = baby?.id ?? null;
  }
  if (p.id) {
    const [row] = await db
      .update(person)
      .set({ ...values, breastfeedingForPersonId })
      .where(and(eq(person.id, p.id), eq(person.householdId, householdId)))
      .returning({ id: person.id });
    if (!row) throw new Error("Kişi bulunamadı.");
    return row.id;
  }
  const existing = await db.select({ id: person.id }).from(person).where(eq(person.householdId, householdId));
  const [row] = await db
    .insert(person)
    .values({ ...values, breastfeedingForPersonId, householdId, sort: existing.length })
    .returning({ id: person.id });
  return row.id;
}

export async function deletePerson(db: Db, householdId: string, personId: string) {
  await db.transaction(async (tx) => {
    await tx
      .update(person)
      .set({ breastfeedingForPersonId: null })
      .where(and(eq(person.householdId, householdId), eq(person.breastfeedingForPersonId, personId)));
    await tx.delete(person).where(and(eq(person.id, personId), eq(person.householdId, householdId)));
  });
}

export async function upsertPet(db: Db, householdId: string, raw: PetForm) {
  const p = petSchema.parse(raw);
  if (p.id) {
    const [row] = await db
      .update(pet)
      .set(petValues(p))
      .where(and(eq(pet.id, p.id), eq(pet.householdId, householdId)))
      .returning({ id: pet.id });
    if (!row) throw new Error("Evcil hayvan bulunamadı.");
    return row.id;
  }
  const [row] = await db
    .insert(pet)
    .values({ ...petValues(p), householdId })
    .returning({ id: pet.id });
  return row.id;
}

export async function deletePet(db: Db, householdId: string, petId: string) {
  await db.delete(pet).where(and(eq(pet.id, petId), eq(pet.householdId, householdId)));
}

/** Isıtılmayan ve kış sıcaklığı bilinmeyen konum için bir donma testi görevi olsun; zaten varsa yenisi açılmaz. */
async function ensureFreezeTest(db: Db, householdId: string, locationId: string, today: string) {
  const [existing] = await db
    .select({ id: check.id })
    .from(check)
    .where(and(eq(check.locationId, locationId), eq(check.kind, "freeze_test"), eq(check.householdId, householdId)))
    .limit(1);
  if (existing) return;
  const [hh] = await db
    .select({ seasonWinterStart: household.seasonWinterStart })
    .from(household)
    .where(eq(household.id, householdId));
  await db.insert(check).values({
    householdId,
    locationId,
    kind: "freeze_test",
    intervalDays: 365,
    nextDueOn: freezeTestDueOn(today, hh?.seasonWinterStart ?? "10-15"),
    note: "En soğuk gecede dolaba bir bardak su koyun; sabah donmuş mu?",
  });
}

export async function upsertLocation(db: Db, householdId: string, raw: LocationForm, today: string) {
  const l = locationSchema.parse(raw);
  const values = locationValues(l);
  const needsFreezeTest = !values.heated && values.winterMinC == null;
  if (l.id) {
    const [row] = await db
      .update(location)
      .set(values)
      .where(and(eq(location.id, l.id), eq(location.householdId, householdId)))
      .returning({ id: location.id });
    if (!row) throw new Error("Konum bulunamadı.");
    if (needsFreezeTest) {
      // Konum sonradan "ısıtılmıyor" yapıldı ya da kış sıcaklığı silindi: donma testi görevi açılır.
      await ensureFreezeTest(db, householdId, row.id, today);
    } else {
      // Donma bilgisi girildi ya da konum ısıtılıyor: bekleyen donma testi görevi kapanır.
      await db
        .delete(check)
        .where(and(eq(check.locationId, row.id), eq(check.kind, "freeze_test"), eq(check.householdId, householdId)));
    }
    return row.id;
  }
  const existing = await db.select({ id: location.id }).from(location).where(eq(location.householdId, householdId));
  const [row] = await db
    .insert(location)
    .values({ ...values, householdId, qrToken: newQrToken(), sort: existing.length })
    .returning({ id: location.id });
  if (needsFreezeTest) await ensureFreezeTest(db, householdId, row.id, today);
  return row.id;
}

/** Taşırken yazılan konum: aynı adlı konum varsa o, yoksa yeni konum. Hane sınırdaysa null. */
export async function openLocation(db: Db, householdId: string, raw: Pick<LocationForm, "name" | "heated">, today: string): Promise<string | null> {
  const l = locationSchema.parse(raw);
  const all = await db.select({ id: location.id, name: location.name }).from(location).where(eq(location.householdId, householdId));
  const same = all.find((x) => normalizeTr(x.name).trim() === normalizeTr(l.name).trim());
  if (same) return same.id;
  return all.length >= MAX_LOCATIONS ? null : upsertLocation(db, householdId, l, today);
}

export async function deleteLocation(db: Db, householdId: string, locationId: string) {
  await db.delete(location).where(and(eq(location.id, locationId), eq(location.householdId, householdId)));
}

export async function upsertPlan(db: Db, householdId: string, raw: PlanForm) {
  const p = planSchema.parse(raw);
  const values = {
    // Kendiliğinden verilen ad ("Ev — 14 gün") süre değişince eskimesin
    name: (/^Ev — \d+ gün$/.test(p.name ?? "") ? "" : p.name) || (p.evacuation ? BAG_PLAN_NAME : homePlanName(p.days)),
    days: p.days,
    outages: p.outages,
    evacuation: p.evacuation,
    seasonMode: p.seasonMode,
    campStove: p.campStove,
    active: p.active,
    // Çantanın içeriği riske göre değişmez (SPEC §5.23)
    ...(p.risks === undefined ? {} : { risks: p.evacuation ? null : p.risks }),
  };
  if (p.id) {
    const [row] = await db
      .update(plan)
      .set(values)
      .where(and(eq(plan.id, p.id), eq(plan.householdId, householdId)))
      .returning({ id: plan.id });
    if (!row) throw new Error("Plan bulunamadı.");
    return row.id;
  }
  const existing = await db.select({ id: plan.id }).from(plan).where(eq(plan.householdId, householdId));
  const [row] = await db
    .insert(plan)
    .values({ ...values, householdId, sort: existing.length })
    .returning({ id: plan.id });
  return row.id;
}

/**
 * Çıkış çantası planını açar ya da kapatır: kapatınca plan ve çantadaki ürünler silinmez, uyarısı ve puanı durur.
 * Açarken varsa eskisi etkinleşir, yoksa 72 saatlik yeni plan açılır.
 */
export async function setBagPlan(db: Db, householdId: string, on: boolean, seasonMode: "auto" | "both" = "auto"): Promise<void> {
  const bags = await db.select({ id: plan.id, active: plan.active }).from(plan).where(and(eq(plan.householdId, householdId), eq(plan.evacuation, true))).orderBy(plan.sort);
  if (!on) {
    await db.update(plan).set({ active: false }).where(and(eq(plan.householdId, householdId), eq(plan.evacuation, true), eq(plan.active, true)));
  } else if (!bags.length) {
    const all = await db.select({ id: plan.id }).from(plan).where(eq(plan.householdId, householdId));
    await db.insert(plan).values({ ...bagPlanValues(seasonMode), householdId, sort: all.length });
  } else if (!bags.some((b) => b.active)) {
    await db.update(plan).set({ active: true }).where(eq(plan.id, bags[0].id));
  }
}

export async function setHouseholdPlace(db: Db, householdId: string, place: PlaceForm): Promise<void> {
  await db.update(household).set(placeValues(place)).where(eq(household.id, householdId));
}

export async function deletePlan(db: Db, householdId: string, planId: string) {
  await db.delete(plan).where(and(eq(plan.id, planId), eq(plan.householdId, householdId)));
}

export async function upsertDevice(
  db: Db,
  householdId: string,
  d: {
    id?: string;
    name: string;
    batteryType: "AA" | "AAA" | "18650" | "USB" | "builtin";
    batteryCount: number;
    runtimeHours: number;
    dailyUseHours: number;
  },
) {
  const values = {
    name: d.name,
    batteryType: d.batteryType,
    batteryCount: d.batteryCount,
    runtimeHours: d.runtimeHours,
    dailyUseHours: d.dailyUseHours,
  };
  if (d.id) {
    await db
      .update(device)
      .set(values)
      .where(and(eq(device.id, d.id), eq(device.householdId, householdId)));
    return d.id;
  }
  const [row] = await db
    .insert(device)
    .values({ ...values, householdId })
    .returning({ id: device.id });
  return row.id;
}

export async function deleteDevice(db: Db, householdId: string, deviceId: string) {
  await db.delete(device).where(and(eq(device.id, deviceId), eq(device.householdId, householdId)));
}

export async function locationsByIds(db: Db, householdId: string, ids: string[]) {
  if (!ids.length) return [];
  return db
    .select()
    .from(location)
    .where(and(eq(location.householdId, householdId), inArray(location.id, ids)));
}

