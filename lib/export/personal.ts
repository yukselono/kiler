/**
 * Kişisel verilerin dışa aktarımı (KVKK md. 11; "Kişisel verilerim (JSON)").
 *
 * Yalnızca oturum açmış kullanıcının kendi verisi ve üyesi olduğu haneler toplanır:
 * - hesap (e-posta, ad, oluşturulma), etkin oturumlar (belirteç olmadan),
 * - üyelikler ve roller, kişisel bildirim ayarları,
 * - her hane için: ayarlar, kişiler (doğum tarihi ve sağlık alanları dahil), evcil hayvanlar, konumlar, cihazlar,
 *   sağlık bilgisi rızası,
 * - kullanıcının verdiği rızalar ve kullanıcıya giden e-postaların gönderim kaydı (içerik olmadan),
 * - anlık bildirim alan cihazlar (cihaz etiketi ve bildirim hizmeti).
 *
 * Stok, plan ve sipariş verisi Excel dışa aktarımındadır (/api/export).
 *
 * GENİŞLETME NOKTASI: yeni bir modül (ör. aile acil durum kartı) kendi verisini `HOUSEHOLD_SECTIONS` ya da
 * `ACCOUNT_SECTIONS` dizisine bir bölüm ekleyerek bu dosyaya katar; bölüm yalnızca kendisine verilen hane/kullanıcı
 * kimliğiyle sorgu yapmalıdır (yetki kontrolü burada yapılmış olur).
 *
 * Next.js'e bağlı değildir (testler PGlite ile çalıştırır).
 */
import { and, asc, desc, eq, gt, inArray, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { device, emailLog, household, location, membership, person, pet, session, user } from "@/lib/db/schema";
import { resolveNotify, type NotifySettings } from "@/lib/notify";
import { drillsForExport } from "@/lib/services/drill";
import { quakeCheckinsForExport } from "@/lib/services/quake";
import { loadFamilyCardForExport } from "@/lib/services/family-card";
import { pushSubscriptionsForExport } from "@/lib/services/push";
import { userAgentLabel } from "@/lib/services/sessions";
import { loadFoodFacts } from "@/lib/services/food-facts";
import { loadUseRates } from "@/lib/services/use-rates";

export const PERSONAL_EXPORT_FORMAT = "kiler-kisisel-veriler";
export const PERSONAL_EXPORT_VERSION = 1;

/** Hane düzeyinde ek bölüm: `householdId` kullanıcının üyesi olduğu bir hanedir. */
export interface HouseholdSection {
  key: string;
  collect: (db: Db, ctx: { householdId: string; userId: string }) => Promise<unknown>;
}

/** Hesap düzeyinde ek bölüm. */
export interface AccountSection {
  key: string;
  collect: (db: Db, ctx: { userId: string; householdIds: string[] }) => Promise<unknown>;
}

/**
 * Yeni modüllerin kişisel veri bölümleri. Örnek:
 * `{ key: "emergencyCard", collect: (db, { householdId }) => loadEmergencyCard(db, householdId) }`
 */
export const HOUSEHOLD_SECTIONS: HouseholdSection[] = [
  // Aile acil durum kartı: toplanma alanı, kişiler, önemli numaralar (kişisel veri içerir)
  { key: "familyCard", collect: (db, { householdId }) => loadFamilyCardForExport(db, householdId) },
  // Aile tatbikatları: tarih, süre, katılan sayısı ve not
  { key: "drills", collect: (db, { householdId }) => drillsForExport(db, householdId) },
  // Ürünlere girilen tüketim hızları
  { key: "useRates", collect: (db, { householdId }) => loadUseRates(db, householdId) },
  // Gıdaların yapay zekâdan alınan paket ve kalori bilgisi
  { key: "foodFacts", collect: (db, { householdId }) => loadFoodFacts(db, householdId) },
];
export const ACCOUNT_SECTIONS: AccountSection[] = [
  // Anlık bildirim (Web Push) alan cihazlar: cihaz etiketi ve bildirim hizmeti (uç nokta ve anahtarlar olmadan)
  { key: "pushSubscriptions", collect: (db, { userId }) => pushSubscriptionsForExport(db, userId) },
  // Deprem sonrası durum bildirimleri ("İyiyim / Yardım lazım"); 30 gün saklanır
  { key: "quakeCheckins", collect: (db, { userId }) => quakeCheckinsForExport(db, userId) },
];

type Iso = string;
const iso = (d: Date | null | undefined): Iso | null => (d ? d.toISOString() : null);

export interface PersonalDataExport {
  format: typeof PERSONAL_EXPORT_FORMAT;
  version: number;
  exportedAt: Iso;
  account: {
    id: string;
    email: string;
    name: string;
    emailVerified: boolean;
    createdAt: Iso;
  };
  sessions: { device: string; userAgent: string | null; ipAddress: string | null; createdAt: Iso; lastActiveAt: Iso; expiresAt: Iso }[];
  memberships: {
    householdId: string;
    householdName: string;
    role: "owner" | "editor" | "viewer";
    joinedAt: Iso;
    notificationSettings: NotifySettings;
  }[];
  consents: { kind: "health_data"; householdId: string; householdName: string; givenAt: Iso }[];
  households: Record<string, unknown>[];
  emails: { kind: string; subject: string; status: string; sentAt: Iso }[];
  /** Ek modüllerin hesap düzeyindeki bölümleri */
  extra: Record<string, unknown>;
}

export async function collectPersonalData(db: Db, userId: string, now: Date = new Date()): Promise<PersonalDataExport> {
  const [u] = await db.select().from(user).where(eq(user.id, userId));
  if (!u) throw new Error("Kullanıcı bulunamadı.");

  const memberships = await db
    .select({ membership, household })
    .from(membership)
    .innerJoin(household, eq(household.id, membership.householdId))
    .where(eq(membership.userId, userId))
    .orderBy(asc(membership.createdAt));
  const householdIds = memberships.map((m) => m.household.id);

  const [sessions, people, pets, locations, devices, emails] = await Promise.all([
    db
      .select()
      .from(session)
      .where(and(eq(session.userId, userId), gt(session.expiresAt, now)))
      .orderBy(desc(session.updatedAt)),
    householdIds.length
      ? db.select().from(person).where(inArray(person.householdId, householdIds)).orderBy(asc(person.sort), asc(person.createdAt))
      : Promise.resolve([]),
    householdIds.length
      ? db.select().from(pet).where(inArray(pet.householdId, householdIds)).orderBy(asc(pet.createdAt))
      : Promise.resolve([]),
    householdIds.length
      ? db.select().from(location).where(inArray(location.householdId, householdIds)).orderBy(asc(location.sort), asc(location.createdAt))
      : Promise.resolve([]),
    householdIds.length
      ? db.select().from(device).where(inArray(device.householdId, householdIds)).orderBy(asc(device.createdAt))
      : Promise.resolve([]),
    db
      .select({ kind: emailLog.kind, subject: emailLog.subject, status: emailLog.status, createdAt: emailLog.createdAt })
      .from(emailLog)
      .where(sql`lower(${emailLog.to}) = ${u.email.trim().toLowerCase()}`)
      .orderBy(desc(emailLog.createdAt)),
  ]);

  const nicknameById = new Map(people.map((p) => [p.id, p.nickname] as const));

  const households: Record<string, unknown>[] = [];
  for (const { membership: m, household: h } of memberships) {
    const entry: Record<string, unknown> = {
      id: h.id,
      name: h.name,
      yourRole: m.role,
      settings: {
        country: h.country,
        city: h.city,
        district: h.district,
        lat: h.lat,
        lon: h.lon,
        timezone: h.timezone,
        floor: h.floor,
        hasBoosterPump: h.hasBoosterPump,
        heating: h.heating,
        cooking: h.cooking,
        balcony: h.balcony,
        hasCar: h.hasCar,
        seasonWinterStart: h.seasonWinterStart,
        seasonSummerStart: h.seasonSummerStart,
        paramsOverride: h.params,
        createdAt: iso(h.createdAt),
        updatedAt: iso(h.updatedAt),
      },
      healthConsent: h.healthConsentAt ? { givenAt: iso(h.healthConsentAt), givenByYou: h.healthConsentBy === userId } : null,
      notificationSettings: resolveNotify(m.notify),
      people: people
        .filter((p) => p.householdId === h.id)
        .map((p) => ({
          id: p.id,
          nickname: p.nickname,
          birthDate: p.birthDate,
          birthPrecision: p.birthPrecision,
          sex: p.sex,
          activity: p.activity,
          infantFeeding: p.infantFeeding,
          formulaMlPerDay: p.formulaMlPerDay,
          usesDiapers: p.usesDiapers,
          diaperSize: p.diaperSize,
          dietFlags: p.dietFlags,
          complementaryFoodApproved: p.complementaryFoodApproved,
          health: {
            pregnancyDue: p.pregnancyDue,
            breastfeedingFor: p.breastfeedingForPersonId ? (nicknameById.get(p.breastfeedingForPersonId) ?? null) : null,
            hasRegularMeds: p.hasRegularMeds,
            medsPlanDiscussed: p.medsPlanDiscussed,
            dietNote: p.dietNote,
          },
          createdAt: iso(p.createdAt),
          updatedAt: iso(p.updatedAt),
        })),
      pets: pets
        .filter((p) => p.householdId === h.id)
        .map((p) => ({
          name: p.name,
          species: p.species,
          weightKg: p.weightKg,
          foodGPerDay: p.foodGPerDay,
          waterLPerDay: p.waterLPerDay,
          createdAt: iso(p.createdAt),
        })),
      // QR belirteci bir erişim anahtarıdır; dosyaya yazılmaz.
      locations: locations
        .filter((l) => l.householdId === h.id)
        .map((l) => ({
          name: l.name,
          heated: l.heated,
          winterMinC: l.winterMinC,
          summerMaxC: l.summerMaxC,
          sunlight: l.sunlight,
          humidity: l.humidity,
          floorLevelOpen: l.floorLevelOpen,
          childLock: l.childLock,
          isHigh: l.isHigh,
          createdAt: iso(l.createdAt),
        })),
      devices: devices
        .filter((d) => d.householdId === h.id)
        .map((d) => ({
          name: d.name,
          batteryType: d.batteryType,
          batteryCount: d.batteryCount,
          runtimeHours: d.runtimeHours,
          dailyUseHours: d.dailyUseHours,
        })),
    };
    for (const section of HOUSEHOLD_SECTIONS) {
      entry[section.key] = await section.collect(db, { householdId: h.id, userId });
    }
    households.push(entry);
  }

  const extra: Record<string, unknown> = {};
  for (const section of ACCOUNT_SECTIONS) {
    extra[section.key] = await section.collect(db, { userId, householdIds });
  }

  return {
    format: PERSONAL_EXPORT_FORMAT,
    version: PERSONAL_EXPORT_VERSION,
    exportedAt: now.toISOString(),
    account: {
      id: u.id,
      email: u.email,
      name: u.name,
      emailVerified: u.emailVerified,
      createdAt: u.createdAt.toISOString(),
    },
    sessions: sessions.map((s) => ({
      device: userAgentLabel(s.userAgent),
      userAgent: s.userAgent,
      ipAddress: s.ipAddress,
      createdAt: s.createdAt.toISOString(),
      lastActiveAt: s.updatedAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(),
    })),
    memberships: memberships.map(({ membership: m, household: h }) => ({
      householdId: h.id,
      householdName: h.name,
      role: m.role,
      joinedAt: m.createdAt.toISOString(),
      notificationSettings: resolveNotify(m.notify),
    })),
    consents: memberships
      .filter(({ household: h }) => h.healthConsentAt && h.healthConsentBy === userId)
      .map(({ household: h }) => ({
        kind: "health_data" as const,
        householdId: h.id,
        householdName: h.name,
        givenAt: h.healthConsentAt!.toISOString(),
      })),
    households,
    emails: emails.map((e) => ({ kind: e.kind, subject: e.subject, status: e.status, sentAt: e.createdAt.toISOString() })),
    extra,
  };
}
