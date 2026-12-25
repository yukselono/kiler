/**
 * Kiler veritabanı şeması (Drizzle, Postgres).
 * SPEC §9 veri modeli + Better Auth tabloları + uygulamanın ihtiyaç duyduğu yardımcı tablolar.
 */
import { relations, sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import type { NotifySettings } from "@/lib/notify";
import type { PlanRisks } from "@/lib/risk/risks";
import type { ParamsOverride } from "@/lib/engine/params";
import type { PackInfo, TraceStep } from "@/lib/engine/types";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => ts("created_at").notNull().defaultNow();
const updatedAt = () =>
  ts("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/* ------------------------------------------------------------------ */
/* Better Auth                                                         */
/* ------------------------------------------------------------------ */

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: ts("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: ts("access_token_expires_at"),
    refreshTokenExpiresAt: ts("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("account_user_idx").on(t.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

/**
 * Better Auth istek sınırı (rateLimit.storage = "database"): sunucusuz örnekler arasında ortak sayaç.
 * Alan adları Better Auth'un `rateLimit` modeliyle aynı olmalı (key, count, lastRequest: ms).
 */
export const rateLimit = pgTable(
  "rate_limit",
  {
    id: text("id").primaryKey(),
    key: text("key").notNull().unique(),
    count: integer("count").notNull(),
    lastRequest: bigint("last_request", { mode: "number" }).notNull(),
  },
  (t) => [index("rate_limit_last_request_idx").on(t.lastRequest)],
);

/* ------------------------------------------------------------------ */
/* Hane, üyelik, davet                                                 */
/* ------------------------------------------------------------------ */

export const household = pgTable("household", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  /** Ülke kodu (lib/risk/countries.ts); risk düzeyleri ve ulusal süre önerisi buna göre */
  country: text("country").notNull().default("TR"),
  city: text("city"),
  /** İlçe (isteğe bağlı): yalnızca risk düzeyi için */
  district: text("district"),
  lat: doublePrecision("lat"),
  lon: doublePrecision("lon"),
  timezone: text("timezone").notNull().default("Europe/Istanbul"),
  floor: text("floor", { enum: ["ground", "mid", "top"] }).notNull().default("mid"),
  hasBoosterPump: boolean("has_booster_pump").notNull().default(false),
  heating: text("heating", { enum: ["combi", "central", "electric", "stove"] })
    .notNull()
    .default("combi"),
  cooking: text("cooking", { enum: ["gas", "electric", "induction"] }).notNull().default("gas"),
  balcony: text("balcony", { enum: ["none", "open", "closed"] }).notNull().default("none"),
  hasCar: boolean("has_car").notNull().default(false),
  /** Kamp ocağının valf tipi (SPEC §6.4; bkz. lib/engine/valve.ts). null: katalogdaki ocağın valf tipi varsayılır. */
  stoveValveType: text("stove_valve_type"),
  seasonWinterStart: text("season_winter_start").notNull().default("10-15"),
  seasonSummerStart: text("season_summer_start").notNull().default("05-15"),
  params: jsonb("params").$type<ParamsOverride>().notNull().default({}),
  lastEvaluatedOn: date("last_evaluated_on", { mode: "string" }),
  /** Sağlık bilgileri (hamilelik, emzirme, düzenli ilaç, alerji/beslenme notu) için açık rıza zamanı (KVKK md. 6) */
  healthConsentAt: ts("health_consent_at"),
  /** Rızayı veren üye (hesabı silinirse boşalır) */
  healthConsentBy: text("health_consent_by").references(() => user.id, { onDelete: "set null" }),
  /** Döner kiler otomatik pilotu: yeni ayın ilk açılışında o ayın yenileme miktarları listeye eklenir */
  rotationAutopilot: boolean("rotation_autopilot").notNull().default(false),
  /** Otomatik pilotun en son uyguladığı ay ('YYYY-MM'); aynı ay iki kez eklenmez */
  rotationAppliedMonth: text("rotation_applied_month"),
  /** Bütçeli doldurma planı için aylık bütçe (₺); null: belirlenmedi (bkz. lib/plan/budget.ts) */
  monthlyBudget: numeric("monthly_budget", { precision: 12, scale: 2, mode: "number" }),
  /** Panodaki "İlk adımlar" kartı kapatıldı (lib/services/setup.ts) */
  setupDismissedAt: ts("setup_dismissed_at"),
  /** Konum QR etiketleri ilk kez yazdırıldı (GET /api/labels) */
  labelsPrintedAt: ts("labels_printed_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const membership = pgTable(
  "membership",
  {
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role", { enum: ["owner", "editor", "viewer"] }).notNull(),
    notify: jsonb("notify").$type<Partial<NotifySettings>>().notNull().default({}),
    lastDigestAt: ts("last_digest_at"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.householdId, t.userId] }), index("membership_user_idx").on(t.userId)],
);

export const invite = pgTable(
  "invite",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role", { enum: ["editor", "viewer"] }).notNull().default("editor"),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: ts("expires_at").notNull(),
    acceptedAt: ts("accepted_at"),
    acceptedBy: text("accepted_by").references(() => user.id, { onDelete: "set null" }),
    invitedBy: text("invited_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    index("invite_household_idx").on(t.householdId),
    // Davet eden kişi başına günlük sınır (tüm haneler)
    index("invite_invited_by_idx").on(t.invitedBy, t.createdAt),
    // Yalnızca davetle kayıt modunda: adrese bekleyen davet var mı?
    index("invite_email_idx").on(t.email),
  ],
);

/* ------------------------------------------------------------------ */
/* Kişiler, evcil hayvanlar, cihazlar                                  */
/* ------------------------------------------------------------------ */

export const person = pgTable(
  "person",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    nickname: text("nickname").notNull(),
    birthDate: date("birth_date", { mode: "string" }).notNull(),
    birthPrecision: text("birth_precision", { enum: ["day", "month", "year"] })
      .notNull()
      .default("month"),
    sex: text("sex", { enum: ["female", "male", "unspecified"] }).notNull().default("unspecified"),
    activity: text("activity", { enum: ["sedentary", "moderate", "active"] })
      .notNull()
      .default("sedentary"),
    pregnancyDue: date("pregnancy_due", { mode: "string" }),
    breastfeedingForPersonId: uuid("breastfeeding_for_person_id"),
    infantFeeding: text("infant_feeding", { enum: ["breast", "formula", "mixed"] }),
    formulaMlPerDay: integer("formula_ml_per_day"),
    usesDiapers: boolean("uses_diapers").notNull().default(false),
    diaperSize: text("diaper_size"),
    dietFlags: text("diet_flags").array().notNull().default(sql`'{}'::text[]`),
    /** Kısa alerji / beslenme notu (sağlık bilgisi: hane açık rızası olmadan saklanmaz) */
    dietNote: text("diet_note"),
    hasRegularMeds: boolean("has_regular_meds").notNull().default(false),
    medsPlanDiscussed: boolean("meds_plan_discussed").notNull().default(false),
    complementaryFoodApproved: boolean("complementary_food_approved").notNull().default(false),
    sort: integer("sort").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("person_household_idx").on(t.householdId)],
);

export const pet = pgTable("pet", {
  id: uuid("id").primaryKey().defaultRandom(),
  householdId: uuid("household_id")
    .notNull()
    .references(() => household.id, { onDelete: "cascade" }),
  name: text("name").notNull().default(""),
  species: text("species").notNull(),
  weightKg: doublePrecision("weight_kg"),
  foodGPerDay: doublePrecision("food_g_per_day").notNull().default(0),
  waterLPerDay: doublePrecision("water_l_per_day").notNull().default(0),
  createdAt: createdAt(),
});

export const device = pgTable("device", {
  id: uuid("id").primaryKey().defaultRandom(),
  householdId: uuid("household_id")
    .notNull()
    .references(() => household.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  batteryType: text("battery_type", { enum: ["AA", "AAA", "18650", "USB", "builtin"] }).notNull(),
  batteryCount: integer("battery_count").notNull().default(1),
  runtimeHours: doublePrecision("runtime_hours").notNull().default(10),
  dailyUseHours: doublePrecision("daily_use_hours").notNull().default(2),
  createdAt: createdAt(),
});

/* ------------------------------------------------------------------ */
/* Konumlar                                                            */
/* ------------------------------------------------------------------ */

export const location = pgTable(
  "location",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    heated: boolean("heated").notNull().default(true),
    winterMinC: doublePrecision("winter_min_c"),
    summerMaxC: doublePrecision("summer_max_c"),
    sunlight: boolean("sunlight").notNull().default(false),
    humidity: text("humidity", { enum: ["normal", "humid"] }).notNull().default("normal"),
    floorLevelOpen: boolean("floor_level_open").notNull().default(false),
    childLock: boolean("child_lock").notNull().default(false),
    isHigh: boolean("is_high").notNull().default(false),
    qrToken: text("qr_token").notNull().unique(),
    sort: integer("sort").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("location_household_idx").on(t.householdId)],
);

/* ------------------------------------------------------------------ */
/* Planlar ve hedefler                                                 */
/* ------------------------------------------------------------------ */

export const plan = pgTable(
  "plan",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    days: integer("days").notNull(),
    outages: text("outages").array().notNull().default(sql`'{}'::text[]`),
    evacuation: boolean("evacuation").notNull().default(false),
    seasonMode: text("season_mode", { enum: ["auto", "both"] }).notNull().default("auto"),
    campStove: boolean("camp_stove").notNull().default(true),
    /** Seçilen riskler ve düzeyleri (SPEC §5.23); null: risk seçilmemiş genel plan */
    risks: jsonb("risks").$type<PlanRisks>(),
    active: boolean("active").notNull().default(true),
    sort: integer("sort").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("plan_household_idx").on(t.householdId)],
);

/* ------------------------------------------------------------------ */
/* Katalog ve ürünler                                                  */
/* ------------------------------------------------------------------ */

export type StorageHint = { text?: string; summer?: string; winter?: string };

export const catalogItem = pgTable(
  "catalog_item",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    category: text("category").notNull(),
    unit: text("unit").notNull(),
    defaultPriority: text("default_priority", { enum: ["kritik", "onemli", "iyi", "doktora"] })
      .notNull()
      .default("onemli"),
    preferredSource: text("preferred_source"),
    dateTypeDefault: text("date_type_default", { enum: ["STT", "TETT", "SKT", "none"] })
      .notNull()
      .default("none"),
    checkKind: text("check_kind", {
      enum: ["recharge", "battery_test", "pressure", "sensor_test", "kit_review", "freeze_test"],
    }),
    checkIntervalDays: integer("check_interval_days"),
    sensitivities: text("sensitivities").array().notNull().default(sql`'{}'::text[]`),
    maxStorageC: doublePrecision("max_storage_c"),
    valveType: text("valve_type"),
    ruleKey: text("rule_key"),
    scope: text("scope", { enum: ["home", "bag", "both"] }).notNull().default("home"),
    packSize: doublePrecision("pack_size"),
    packUnit: text("pack_unit"),
    kcalPerPack: doublePrecision("kcal_per_pack"),
    defaultQuantity: doublePrecision("default_quantity"),
    storageHint: jsonb("storage_hint").$type<StorageHint>(),
    note: text("note"),
    householdId: uuid("household_id").references(() => household.id, { onDelete: "cascade" }),
    sort: integer("sort").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    unique("catalog_item_household_slug_uq").on(t.householdId, t.slug).nullsNotDistinct(),
    index("catalog_item_household_idx").on(t.householdId),
  ],
);

/** Hanenin genel katalog kalemi için kendi tercihleri (mağaza, not, öncelik, tercih edilen ürün). */
export const catalogPref = pgTable(
  "catalog_pref",
  {
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    catalogItemId: uuid("catalog_item_id")
      .notNull()
      .references(() => catalogItem.id, { onDelete: "cascade" }),
    preferredSource: text("preferred_source"),
    preferredProductId: uuid("preferred_product_id"),
    priority: text("priority", { enum: ["kritik", "onemli", "iyi", "doktora"] }),
    checkIntervalDays: integer("check_interval_days"),
    storageHint: jsonb("storage_hint").$type<StorageHint>(),
    note: text("note"),
    /**
     * Hanenin girdiği tahmini fiyat (₺): bir satın alma birimi için (paket bilgisi varsa bir paket, yoksa kalemin
     * biriminden bir tane). Bütçe planı yalnızca son sipariş fiyatı yoksa kullanır.
     */
    priceEstimate: numeric("price_estimate", { precision: 12, scale: 2, mode: "number" }),
    /** "Yapılacak" kaleminde işin yapıldığı gün (SPEC §5.3); null: yapılmadı */
    doneOn: date("done_on", { mode: "string" }),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.householdId, t.catalogItemId] })],
);

/** Hanenin bir ürün için girdiği tüketim hızı (SPEC §5.21); satır yoksa tahmin geçerlidir. */
export const useRate = pgTable(
  "use_rate",
  {
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    /** `paceKey`: kalem slug'ı, sadeleştirilmiş ürün adı ve hızın birimi */
    productKey: text("product_key").notNull(),
    /** Ayda kaç birim (kutu, paket, kg, L) */
    perMonth: doublePrecision("per_month").notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.householdId, t.productKey] })],
);

/** Gıdanın yapay zekâdan alınan paket bilgisi: ürün başına bir satır (SPEC §5.4). Bilinmeyen değer null. */
export const foodFact = pgTable(
  "food_fact",
  {
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    /** `foodKey`: kalem, birim, ürün adı, fiş satırı ve paket */
    foodKey: text("food_key").notNull(),
    /** Kullanılmıyor (ilk sürüm: paketteki parça sayısı); sütun silmek iki yayın ister */
    pieces: doublePrecision("pieces"),
    /** Kayıttaki bir birimin ağırlığı (g; sıvıda ml). Sütun adı ilk sürümden kaldı */
    unitG: doublePrecision("pack_g"),
    kcalPer100: doublePrecision("kcal_per_100"),
    /** Oda sıcaklığında dayanır; değilse acil durum stoku sayılmaz */
    shelfStable: boolean("shelf_stable").notNull(),
    model: text("model").notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.householdId, t.foodKey] })],
);

export const product = pgTable(
  "product",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    catalogItemId: uuid("catalog_item_id").references(() => catalogItem.id, { onDelete: "set null" }),
    householdId: uuid("household_id").references(() => household.id, { onDelete: "cascade" }),
    brand: text("brand"),
    name: text("name").notNull(),
    barcode: text("barcode"),
    packSize: doublePrecision("pack_size"),
    packUnit: text("pack_unit"),
    kcalPerPack: doublePrecision("kcal_per_pack"),
    /** Gaz kartuşu/ocak ürünlerinde valf tipi (lib/engine/valve.ts); null: katalog kaleminin valf tipi */
    valveType: text("valve_type"),
    url: text("url"),
    source: text("source", { enum: ["manual", "openfoodfacts", "import"] }).notNull().default("manual"),
    imageUrl: text("image_url"),
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("product_barcode_idx").on(t.barcode),
    index("product_household_idx").on(t.householdId),
  ],
);

/** Open Food Facts yanıt önbelleği (haneden bağımsız). */
export const barcodeCache = pgTable("barcode_cache", {
  ean: text("ean").primaryKey(),
  found: boolean("found").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown> | null>(),
  fetchedAt: ts("fetched_at").notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/* Stok (lot), bakım görevleri                                         */
/* ------------------------------------------------------------------ */

export const lot = pgTable(
  "lot",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    catalogItemId: uuid("catalog_item_id")
      .notNull()
      .references(() => catalogItem.id, { onDelete: "restrict" }),
    productId: uuid("product_id").references(() => product.id, { onDelete: "set null" }),
    locationId: uuid("location_id").references(() => location.id, { onDelete: "set null" }),
    quantity: doublePrecision("quantity").notNull().default(1),
    unit: text("unit").notNull(),
    dateType: text("date_type", { enum: ["STT", "TETT", "SKT", "check", "none"] })
      .notNull()
      .default("none"),
    expiresOn: date("expires_on", { mode: "string" }),
    datePrecision: text("date_precision", { enum: ["day", "month", "year"] }),
    status: text("status", {
      enum: ["active", "opened", "consumed", "discarded", "donated", "in_bag"],
    })
      .notNull()
      .default("active"),
    openedOn: date("opened_on", { mode: "string" }),
    useWithinDaysAfterOpen: integer("use_within_days_after_open"),
    acquiredOn: date("acquired_on", { mode: "string" }),
    price: numeric("price", { precision: 12, scale: 2, mode: "number" }),
    orderLineId: uuid("order_line_id"),
    note: text("note"),
    needsCheck: boolean("needs_check").notNull().default(false),
    /** Kullanıcının "bu kalem değil" dediği plan kalemleri: planda bir daha önerilmez (SPEC §5.4) */
    notItemIds: uuid("not_item_ids").array().notNull().default(sql`'{}'::uuid[]`),
    lastVerifiedAt: ts("last_verified_at"),
    createdAt: createdAt(),
    createdBy: text("created_by"),
    updatedAt: updatedAt(),
    updatedBy: text("updated_by"),
    version: integer("version").notNull().default(1),
  },
  (t) => [
    index("lot_household_idx").on(t.householdId),
    index("lot_household_updated_idx").on(t.householdId, t.updatedAt),
    index("lot_location_idx").on(t.locationId),
    index("lot_catalog_idx").on(t.catalogItemId),
  ],
);

export const check = pgTable(
  "check",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    lotId: uuid("lot_id").references(() => lot.id, { onDelete: "cascade" }),
    catalogItemId: uuid("catalog_item_id").references(() => catalogItem.id, { onDelete: "cascade" }),
    locationId: uuid("location_id").references(() => location.id, { onDelete: "cascade" }),
    kind: text("kind", {
      enum: ["recharge", "battery_test", "pressure", "sensor_test", "kit_review", "freeze_test", "drill"],
    }).notNull(),
    intervalDays: integer("interval_days"),
    lastDoneOn: date("last_done_on", { mode: "string" }),
    nextDueOn: date("next_due_on", { mode: "string" }),
    note: text("note"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("check_household_idx").on(t.householdId)],
);

export const target = pgTable(
  "target",
  {
    planId: uuid("plan_id")
      .notNull()
      .references(() => plan.id, { onDelete: "cascade" }),
    catalogItemId: uuid("catalog_item_id")
      .notNull()
      .references(() => catalogItem.id, { onDelete: "cascade" }),
    quantity: doublePrecision("quantity").notNull(),
    unit: text("unit").notNull(),
    priority: text("priority", { enum: ["kritik", "onemli", "iyi", "doktora"] }).notNull(),
    reason: text("reason").notNull().default(""),
    trace: jsonb("trace").$type<TraceStep[]>().notNull().default([]),
    pack: jsonb("pack").$type<PackInfo | null>(),
    note: text("note"),
    isOverride: boolean("is_override").notNull().default(false),
    overrideQuantity: doublePrecision("override_quantity"),
    overrideNote: text("override_note"),
    computedAt: ts("computed_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.planId, t.catalogItemId] })],
);

/* ------------------------------------------------------------------ */
/* Siparişler ve alışveriş listesi                                     */
/* ------------------------------------------------------------------ */

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    site: text("site").notNull().default(""),
    orderNo: text("order_no"),
    orderedOn: date("ordered_on", { mode: "string" }),
    status: text("status", { enum: ["placed", "shipped", "delivered", "cancelled"] })
      .notNull()
      .default("placed"),
    note: text("note"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("orders_household_idx").on(t.householdId)],
);

export const orderLine = pgTable(
  "order_line",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    productId: uuid("product_id").references(() => product.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    quantity: doublePrecision("quantity").notNull().default(1),
    amount: numeric("amount", { precision: 12, scale: 2, mode: "number" }),
    eta: date("eta", { mode: "string" }),
    catalogItemId: uuid("catalog_item_id").references(() => catalogItem.id, { onDelete: "set null" }),
    receivedOn: date("received_on", { mode: "string" }),
    createdAt: createdAt(),
  },
  (t) => [index("order_line_order_idx").on(t.orderId)],
);

export const listItem = pgTable(
  "list_item",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    catalogItemId: uuid("catalog_item_id").references(() => catalogItem.id, { onDelete: "set null" }),
    planId: uuid("plan_id").references(() => plan.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    quantity: doublePrecision("quantity").notNull().default(1),
    unit: text("unit").notNull().default("adet"),
    store: text("store").notNull().default("Diğer"),
    link: text("link"),
    note: text("note"),
    checked: boolean("checked").notNull().default(false),
    checkedAt: ts("checked_at"),
    checkedBy: text("checked_by"),
    createdBy: text("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("list_item_household_idx").on(t.householdId)],
);

/* ------------------------------------------------------------------ */
/* Uyarılar, e-posta                                                   */
/* ------------------------------------------------------------------ */

export const alert = pgTable(
  "alert",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    rule: text("rule").notNull(),
    subjectType: text("subject_type").notNull(),
    subjectId: text("subject_id").notNull(),
    threshold: text("threshold").notNull().default(""),
    severity: text("severity", { enum: ["critical", "high", "medium", "low"] }).notNull(),
    channel: text("channel", { enum: ["instant", "digest"] }).notNull().default("digest"),
    state: text("state", { enum: ["open", "notified", "snoozed", "acknowledged", "resolved"] })
      .notNull()
      .default("open"),
    title: text("title").notNull().default(""),
    firstSeenAt: ts("first_seen_at").notNull().defaultNow(),
    lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
    lastNotifiedAt: ts("last_notified_at"),
    sendAfter: ts("send_after"),
    snoozeUntil: ts("snooze_until"),
    resolvedAt: ts("resolved_at"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [
    unique("alert_dedupe_uq").on(t.householdId, t.rule, t.subjectType, t.subjectId, t.threshold),
    index("alert_household_state_idx").on(t.householdId, t.state),
  ],
);

/** Hangi üyeye hangi uyarının hangi kanaldan gittiği (bildirim ayarları kişisel). */
export const alertDelivery = pgTable(
  "alert_delivery",
  {
    alertId: uuid("alert_id")
      .notNull()
      .references(() => alert.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** push: Web Push bildirimi (anlık uyarılar; e-postadan ayrı izlenir) */
    channel: text("channel", { enum: ["instant", "digest", "push"] }).notNull(),
    sentAt: ts("sent_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.alertId, t.userId, t.channel] })],
);

export const emailActionToken = pgTable("email_action_token", {
  tokenHash: text("token_hash").primaryKey(),
  alertId: uuid("alert_id").references(() => alert.id, { onDelete: "cascade" }),
  householdId: uuid("household_id").references(() => household.id, { onDelete: "cascade" }),
  userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
  action: text("action", { enum: ["consume", "snooze7", "add_to_list", "unsubscribe"] }).notNull(),
  subjectId: text("subject_id"),
  expiresAt: ts("expires_at").notNull(),
  usedAt: ts("used_at"),
  createdAt: createdAt(),
});

/** Giden e-postaların kaydı. Geliştirmede (RESEND_API_KEY yokken) içerik de saklanır: /dev/posta */
export const emailLog = pgTable(
  "email_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    to: text("to").notNull(),
    subject: text("subject").notNull(),
    kind: text("kind").notNull(),
    html: text("html"),
    text: text("text"),
    /**
     * sent | dev | failed; suppressed: engellenen adrese gönderilmedi; bounced / complained: Resend webhook'u
     * gönderilmiş e-postanın kalıcı geri döndüğünü ya da istenmeyen olarak işaretlendiğini bildirdi.
     */
    status: text("status", { enum: ["sent", "dev", "failed", "suppressed", "bounced", "complained"] }).notNull(),
    providerId: text("provider_id"),
    error: text("error"),
    createdAt: createdAt(),
  },
  (t) => [index("email_log_created_idx").on(t.createdAt), index("email_log_provider_idx").on(t.providerId)],
);

/**
 * E-posta gönderilmeyecek adresler (Resend webhook'u: kalıcı geri dönme ya da şikâyet). Adres küçük harfle saklanır.
 * `bounce`: hiçbir e-posta gönderilmez; `complaint`: yalnızca kullanıcının kendi istediği giriş kodu gönderilir.
 */
export const emailSuppression = pgTable("email_suppression", {
  email: text("email").primaryKey(),
  reason: text("reason", { enum: ["bounce", "complaint"] }).notNull(),
  /** Sağlayıcının verdiği kısa neden (ör. bounce alt türü); kişisel veri içermez */
  detail: text("detail"),
  providerId: text("provider_id"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * Günlük işin hane bazında dağıtım kilidi: `(hane, dilim)` için tek kayıt. Dilim = UTC tarih + çalıştırma penceresi
 * (ör. "2026-12-09@05"). Aynı dilimde üst üste binen çalıştırmalardan (Vercel'in iki kez tetiklemesi, GitHub
 * Actions) yalnızca kaydı ekleyebilen dağıtır.
 */
export const dispatchClaim = pgTable(
  "dispatch_claim",
  {
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    slot: text("slot").notNull(),
    claimedAt: ts("claimed_at").notNull().defaultNow(),
    finishedAt: ts("finished_at"),
  },
  (t) => [primaryKey({ columns: [t.householdId, t.slot] }), index("dispatch_claim_claimed_idx").on(t.claimedAt)],
);

/** Günlük işin genel işaretleri (ör. son temizlik, son yönetici uyarısı): anahtar → son zaman. Seyreltme için. */
export const cronState = pgTable("cron_state", {
  key: text("key").primaryKey(),
  at: ts("at").notNull(),
});

/** Yapılan aile tatbikatları (SPEC §5.14): süre ve adım süreleri; hatırlatma `check` (kind "drill") ile. */
export type DrillStepTime = { id: string; sec: number; skipped?: boolean };

export const drill = pgTable(
  "drill",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    scenario: text("scenario", { enum: ["deprem"] }).notNull().default("deprem"),
    doneOn: date("done_on", { mode: "string" }).notNull(),
    durationSec: integer("duration_sec").notNull(),
    steps: jsonb("steps").$type<DrillStepTime[]>().notNull().default([]),
    participants: integer("participants"),
    note: text("note"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("drill_household_idx").on(t.householdId, t.doneOn)],
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    userId: text("user_id"),
    entity: text("entity").notNull(),
    entityId: text("entity_id").notNull(),
    action: text("action").notNull().default("update"),
    change: jsonb("change").$type<Record<string, unknown>>().notNull().default({}),
    version: integer("version"),
    at: ts("at").notNull().defaultNow(),
  },
  (t) => [index("audit_entity_idx").on(t.householdId, t.entity, t.entityId)],
);

/** Haftalık özette "geçen haftaya göre değişim" için hazırlık skoru geçmişi. */
export const scoreSnapshot = pgTable(
  "score_snapshot",
  {
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plan.id, { onDelete: "cascade" }),
    on: date("on", { mode: "string" }).notNull(),
    score: doublePrecision("score").notNull(),
    criticalScore: doublePrecision("critical_score").notNull(),
  },
  (t) => [primaryKey({ columns: [t.householdId, t.planId, t.on] })],
);

/**
 * Uygulamanın kendi istek sınırları (ör. barkod araması: kullanıcı başına dakikalık ve günlük).
 * Sabit pencere: `windowStart` + pencere süresi geçince sayaç sıfırlanır. Anahtar başına tek satır.
 * Better Auth'un `rate_limit` tablosundan ayrı tutulur: Better Auth kendi en uzun penceresinden eski satırları
 * siler, bu da günlük sayaçları erken sıfırlardı.
 */
export const appRateLimit = pgTable("app_rate_limit", {
  key: text("key").primaryKey(),
  windowStart: ts("window_start").notNull(),
  count: integer("count").notNull().default(0),
});

/**
 * Kayıt davet kodları (`SIGNUP_MODE=invite`): süper yönetici (SUPERADMIN_EMAILS) üretir; kod, hesabı olmayan bir
 * adrese hesap açma hakkı verir. Kodun kendisi saklanmaz: yalnızca SHA-256 özeti ve tanımak için son 4 karakteri.
 * Giriş sayfasında kod bir e-posta adresine ayrılır (`claimedEmail`); o adres hesap açınca kod kullanılmış sayılır ve
 * adres buradan silinir (hesap kaydında yaşar). Kullanılamaz hâle gelen kod 30 gün sonra silinir (lib/services/purge.ts).
 */
export const signupCode = pgTable(
  "signup_code",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    codeHash: text("code_hash").notNull().unique(),
    hint: text("hint").notNull(),
    note: text("note"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    expiresAt: ts("expires_at").notNull(),
    claimedEmail: text("claimed_email"),
    claimedAt: ts("claimed_at"),
    usedBy: text("used_by").references(() => user.id, { onDelete: "set null" }),
    usedAt: ts("used_at"),
    revokedAt: ts("revoked_at"),
  },
  (t) => [index("signup_code_claimed_email_idx").on(t.claimedEmail)],
);

/**
 * Yapay zekâ kullanımı (fotoğraftan ürün okuma): hane başına günlük sınır ve maliyet takibi için her çağrı bir satır.
 * Fotoğraflar ve modelin yanıtı saklanmaz; yalnızca belirteç sayıları.
 */
export const aiUsage = pgTable(
  "ai_usage",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    kind: text("kind", { enum: ["label", "receipt", "paste", "food", "lookup", "link"] }).notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    ok: boolean("ok").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("ai_usage_household_created_idx").on(t.householdId, t.createdAt), index("ai_usage_created_idx").on(t.createdAt)],
);

/* ------------------------------------------------------------------ */
/* Takvim beslemesi, aile acil durum kartı                             */
/* ------------------------------------------------------------------ */

/**
 * Kişisel takvim (ICS) bağlantısı: kullanıcı başına bir gizli belirteç; yalnızca SHA-256 özeti saklanır.
 * Besleme, kullanıcının üye olduğu tüm hanelerin verisini içerir. Yenilenince eski bağlantı çalışmaz.
 */
export const calendarFeed = pgTable("calendar_feed", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  createdAt: createdAt(),
  rotatedAt: ts("rotated_at").notNull().defaultNow(),
  lastAccessedAt: ts("last_accessed_at"),
});

export interface FamilyContact {
  name: string;
  phone: string;
  /** Yakınlık / not ("teyze", "komşu", "aile hekimi") */
  relation?: string;
}

export interface ImportantNumber {
  label: string;
  number: string;
}

/** Deprem hazırlığı kontrol listesinde elle işaretlenen maddeler */
export type FamilyCardChecks = Partial<Record<"anchorFurniture" | "knowGasValve" | "bagNearExit", boolean>>;

/** Hane acil durum kartı (toplanma alanı, iletişim, vana ve sigorta yerleri). Kişisel veri içerir. */
export const familyCard = pgTable("family_card", {
  householdId: uuid("household_id")
    .primaryKey()
    .references(() => household.id, { onDelete: "cascade" }),
  assemblyArea: text("assembly_area"),
  meetingPoint: text("meeting_point"),
  outOfAreaName: text("out_of_area_name"),
  outOfAreaPhone: text("out_of_area_phone"),
  contacts: jsonb("contacts").$type<FamilyContact[]>().notNull().default([]),
  gasValve: text("gas_valve"),
  waterValve: text("water_valve"),
  fuseBox: text("fuse_box"),
  /** Boşsa arayüz varsayılanları (112 vb.) gösterir */
  importantNumbers: jsonb("important_numbers").$type<ImportantNumber[]>().notNull().default([]),
  notes: text("notes"),
  checks: jsonb("checks").$type<FamilyCardChecks>().notNull().default({}),
  updatedBy: text("updated_by"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/* ------------------------------------------------------------------ */
/* Web Push abonelikleri, hava durumu önbelleği                        */
/* ------------------------------------------------------------------ */

/**
 * Bir cihazın (tarayıcının) Web Push aboneliği (RFC 8030/8291). Uç nokta, tarayıcının push hizmetine (Google FCM,
 * Apple, Mozilla, Microsoft) aittir; yük uçtan uca şifrelenir (p256dh + auth). `householdId` boşsa kullanıcının
 * tüm haneleri için geçerlidir. Uç nokta 404/410 dönerse abonelik silinir.
 */
export const pushSubscription = pgTable(
  "push_subscription",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    householdId: uuid("household_id").references(() => household.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    /** Tarayıcının ECDH genel anahtarı (base64url, 65 bayt) */
    p256dh: text("p256dh").notNull(),
    /** Kimlik doğrulama sırrı (base64url, 16 bayt) */
    auth: text("auth").notNull(),
    /** Kısa cihaz etiketi ("Chrome · Android"); tam User-Agent saklanmaz */
    userAgentLabel: text("user_agent_label"),
    createdAt: createdAt(),
    lastSuccessAt: ts("last_success_at"),
    failureCount: integer("failure_count").notNull().default(0),
  },
  (t) => [index("push_subscription_user_idx").on(t.userId)],
);

/** Günlük hava tahmini (Open-Meteo): 0,1° yuvarlanmış koordinat + gün başına bir kayıt. Kişisel veri içermez. */
export interface WeatherDay {
  /** YYYY-MM-DD (koordinatın yerel günü) */
  date: string;
  tMin: number | null;
  tMax: number | null;
  /** km/sa */
  windMax: number | null;
  /** mm */
  precip: number | null;
}

export const weatherCache = pgTable(
  "weather_cache",
  {
    lat: doublePrecision("lat").notNull(),
    lon: doublePrecision("lon").notNull(),
    /** Tahminin alındığı gün (Europe/Istanbul) */
    fetchedOn: date("fetched_on", { mode: "string" }).notNull(),
    fetchedAt: ts("fetched_at").notNull().defaultNow(),
    timezone: text("timezone"),
    days: jsonb("days").$type<WeatherDay[]>().notNull().default([]),
  },
  (t) => [primaryKey({ columns: [t.lat, t.lon, t.fetchedOn] }), index("weather_cache_fetched_idx").on(t.fetchedOn)],
);

/* ------------------------------------------------------------------ */
/* İlişkiler (db.query için)                                           */
/* ------------------------------------------------------------------ */

export const householdRelations = relations(household, ({ many }) => ({
  memberships: many(membership),
  people: many(person),
  pets: many(pet),
  locations: many(location),
  plans: many(plan),
  devices: many(device),
  lots: many(lot),
  orders: many(orders),
}));

export const membershipRelations = relations(membership, ({ one }) => ({
  household: one(household, { fields: [membership.householdId], references: [household.id] }),
  user: one(user, { fields: [membership.userId], references: [user.id] }),
}));

export const personRelations = relations(person, ({ one }) => ({
  household: one(household, { fields: [person.householdId], references: [household.id] }),
}));

export const petRelations = relations(pet, ({ one }) => ({
  household: one(household, { fields: [pet.householdId], references: [household.id] }),
}));

export const deviceRelations = relations(device, ({ one }) => ({
  household: one(household, { fields: [device.householdId], references: [household.id] }),
}));

export const locationRelations = relations(location, ({ one, many }) => ({
  household: one(household, { fields: [location.householdId], references: [household.id] }),
  lots: many(lot),
}));

export const planRelations = relations(plan, ({ one, many }) => ({
  household: one(household, { fields: [plan.householdId], references: [household.id] }),
  targets: many(target),
}));

export const catalogItemRelations = relations(catalogItem, ({ many }) => ({
  products: many(product),
  lots: many(lot),
}));

export const productRelations = relations(product, ({ one }) => ({
  catalogItem: one(catalogItem, { fields: [product.catalogItemId], references: [catalogItem.id] }),
}));

export const lotRelations = relations(lot, ({ one, many }) => ({
  household: one(household, { fields: [lot.householdId], references: [household.id] }),
  catalogItem: one(catalogItem, { fields: [lot.catalogItemId], references: [catalogItem.id] }),
  product: one(product, { fields: [lot.productId], references: [product.id] }),
  location: one(location, { fields: [lot.locationId], references: [location.id] }),
  checks: many(check),
}));

export const checkRelations = relations(check, ({ one }) => ({
  lot: one(lot, { fields: [check.lotId], references: [lot.id] }),
  catalogItem: one(catalogItem, { fields: [check.catalogItemId], references: [catalogItem.id] }),
  location: one(location, { fields: [check.locationId], references: [location.id] }),
}));

export const targetRelations = relations(target, ({ one }) => ({
  plan: one(plan, { fields: [target.planId], references: [plan.id] }),
  catalogItem: one(catalogItem, { fields: [target.catalogItemId], references: [catalogItem.id] }),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  household: one(household, { fields: [orders.householdId], references: [household.id] }),
  lines: many(orderLine),
}));

export const orderLineRelations = relations(orderLine, ({ one }) => ({
  order: one(orders, { fields: [orderLine.orderId], references: [orders.id] }),
  catalogItem: one(catalogItem, { fields: [orderLine.catalogItemId], references: [catalogItem.id] }),
  product: one(product, { fields: [orderLine.productId], references: [product.id] }),
}));

export const listItemRelations = relations(listItem, ({ one }) => ({
  catalogItem: one(catalogItem, { fields: [listItem.catalogItemId], references: [catalogItem.id] }),
}));

export const alertRelations = relations(alert, ({ many }) => ({
  deliveries: many(alertDelivery),
}));

export const alertDeliveryRelations = relations(alertDelivery, ({ one }) => ({
  alert: one(alert, { fields: [alertDelivery.alertId], references: [alert.id] }),
}));

/* Satır tipleri */
export type Household = typeof household.$inferSelect;
export type Membership = typeof membership.$inferSelect;
export type Person = typeof person.$inferSelect;
export type Pet = typeof pet.$inferSelect;
export type Device = typeof device.$inferSelect;
export type Location = typeof location.$inferSelect;
export type Plan = typeof plan.$inferSelect;
export type CatalogItem = typeof catalogItem.$inferSelect;
export type CatalogPref = typeof catalogPref.$inferSelect;
export type Product = typeof product.$inferSelect;
export type Lot = typeof lot.$inferSelect;
export type NewLot = typeof lot.$inferInsert;
export type Check = typeof check.$inferSelect;
export type Drill = typeof drill.$inferSelect;

/**
 * Türkiye ve çevresindeki depremler (SPEC §5.18): AFAD (yoksa EMSC) verisinden, M4 ve üstü. Zamanlanmış iş
 * (/api/cron/deprem) ekler; 30 günden eskiler silinir. Kişisel veri içermez.
 */
export const quake = pgTable(
  "quake",
  {
    /** "afad:737085" · "emsc:…" */
    id: text("id").primaryKey(),
    source: text("source", { enum: ["afad", "emsc"] }).notNull(),
    occurredAt: ts("occurred_at").notNull(),
    lat: doublePrecision("lat").notNull(),
    lon: doublePrecision("lon").notNull(),
    depthKm: doublePrecision("depth_km"),
    magnitude: doublePrecision("magnitude").notNull(),
    magType: text("mag_type"),
    place: text("place").notNull().default(""),
    province: text("province"),
    fetchedAt: ts("fetched_at").notNull().defaultNow(),
  },
  (t) => [index("quake_time_idx").on(t.occurredAt)],
);
export type Quake = typeof quake.$inferSelect;

/** Deprem sonrası "İyiyim / Yardım lazım" bildirimleri: hane, deprem ve kişi başına bir kayıt (son durum). */
export const quakeCheckin = pgTable(
  "quake_checkin",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    quakeId: text("quake_id")
      .notNull()
      .references(() => quake.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["safe", "help"] }).notNull(),
    at: ts("at").notNull().defaultNow(),
  },
  (t) => [unique("quake_checkin_uq").on(t.householdId, t.quakeId, t.userId)],
);
export type QuakeCheckin = typeof quakeCheckin.$inferSelect;
export type TargetRow = typeof target.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type OrderLine = typeof orderLine.$inferSelect;
export type ListItem = typeof listItem.$inferSelect;
export type AlertRow = typeof alert.$inferSelect;
export type EmailSuppression = typeof emailSuppression.$inferSelect;
export type AuditLog = typeof auditLog.$inferSelect;
export type CalendarFeed = typeof calendarFeed.$inferSelect;
export type FamilyCard = typeof familyCard.$inferSelect;
export type PushSubscriptionRow = typeof pushSubscription.$inferSelect;
export type WeatherCacheRow = typeof weatherCache.$inferSelect;
