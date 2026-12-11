/**
 * Çevrimdışı senkron protokolü (SPEC §10.3, §12: `POST /api/sync`).
 * İstemci (Dexie kuyruğu) ve sunucu (route handler) aynı şemaları kullanır; bu dosya
 * sunucuya özgü hiçbir şey içe aktarmaz.
 *
 * İstek:  { householdId?, since, mutations[], pull? }
 * Yanıt:  { householdId, applied[], conflicts[], rejected[], changes, serverTime }
 *
 * Tüm değişiklikler MUTLAK değerdir ({quantity: 3}, {status: "consumed"}, {locationId}): aynı
 * değişiklik iki kez uygulansa da sonuç aynıdır (tekrar gönderim güvenli). Lot ve ürün kimlikleri
 * istemcide üretilir (UUID); `create` tekrar gönderilirse var olan kayıt döner.
 */
import { z } from "zod";
import { isValidIso } from "@/lib/dates";
import type { DatePrecision, DateType, LotStatus } from "@/lib/engine/types";
import { VALVE_TYPES } from "@/lib/engine/valve";
import type { SettledListItem } from "@/lib/list-settle";

/* ------------------------------------------------------------------ */
/* Sabitler                                                            */
/* ------------------------------------------------------------------ */

/** Tek istekte en fazla değişiklik sayısı (istemci kuyruğu bu boyutta parçalar). */
export const SYNC_MAX_MUTATIONS = 200;
/** `since` imlecinden geriye bırakılan pay: saat farkları ve sürmekte olan işlemler için. */
export const SYNC_SKEW_MS = 30_000;
/** Tam görüntüde tüketilmiş/atılmış lotlar kaç gün geriye kadar gönderilir. */
export const FULL_SNAPSHOT_RECENT_DAYS = 30;

export const ACTIVE_LOT_STATUSES = ["active", "opened", "in_bag"] as const satisfies readonly LotStatus[];
export function isActiveStatus(status: LotStatus): boolean {
  return (ACTIVE_LOT_STATUSES as readonly string[]).includes(status);
}

/** Denetim kaydı (audit_log.action) etiketleri: lot sayfasındaki geçmişte gösterilir. */
export const LOT_SYNC_ACTIONS = ["sync", "move", "consume"] as const;
export type LotSyncAction = (typeof LOT_SYNC_ACTIONS)[number];

/* ------------------------------------------------------------------ */
/* Ortak alan şemaları                                                 */
/* ------------------------------------------------------------------ */

const uuid = z.uuid();
const isoDay = z.string().refine((s) => isValidIso(s), "Geçerli bir tarih girin (YYYY-AA-GG).");
const isoDateTime = z.iso.datetime({ offset: true });
const dateTypeSchema = z.enum(["STT", "TETT", "SKT", "check", "none"]);
const precisionSchema = z.enum(["day", "month", "year"]);
const statusSchema = z.enum(["active", "opened", "consumed", "discarded", "donated", "in_bag"]);

/** Ürün görseli yalnızca Open Food Facts'ten (https) gelebilir: hane üyelerine başka adres gösterilmez. */
export function isAllowedImageUrl(raw: string | null | undefined): raw is string {
  if (!raw) return false;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && (url.hostname === "openfoodfacts.org" || url.hostname.endsWith(".openfoodfacts.org"));
  } catch {
    return false;
  }
}

export const EAN_PATTERN = /^\d{8,14}$/;

/** Lot alanları (lib/services/lots.ts `lotFields` ile aynı sınırlar; sunucu ayrıca yeniden doğrular). */
const lotFieldSchemas = {
  catalogItemId: uuid,
  productId: uuid.nullable(),
  locationId: uuid.nullable(),
  quantity: z.number().finite().min(0).max(1_000_000),
  unit: z.string().trim().min(1).max(20),
  dateType: dateTypeSchema,
  expiresOn: isoDay.nullable(),
  datePrecision: precisionSchema.nullable(),
  status: statusSchema,
  openedOn: isoDay.nullable(),
  useWithinDaysAfterOpen: z.number().int().min(0).max(3650).nullable(),
  acquiredOn: isoDay.nullable(),
  note: z.string().trim().max(500).nullable(),
  needsCheck: z.boolean(),
};

/** Kısmi lot güncellemesi: yalnızca gönderilen alanlar yazılır. Boş nesne = "doğrulandı". */
export const lotPatchPayloadSchema = z.object(lotFieldSchemas).partial();
export type LotPatchPayload = z.infer<typeof lotPatchPayloadSchema>;

/** Yeni lot (kimlik mutasyonun `lotId` alanında). */
export const lotCreatePayloadSchema = z.object({
  catalogItemId: lotFieldSchemas.catalogItemId,
  productId: lotFieldSchemas.productId.optional(),
  locationId: lotFieldSchemas.locationId.optional(),
  quantity: lotFieldSchemas.quantity,
  unit: lotFieldSchemas.unit,
  dateType: lotFieldSchemas.dateType,
  expiresOn: lotFieldSchemas.expiresOn.optional(),
  datePrecision: lotFieldSchemas.datePrecision.optional(),
  status: lotFieldSchemas.status.optional(),
  openedOn: lotFieldSchemas.openedOn.optional(),
  useWithinDaysAfterOpen: lotFieldSchemas.useWithinDaysAfterOpen.optional(),
  acquiredOn: lotFieldSchemas.acquiredOn.optional(),
  note: lotFieldSchemas.note.optional(),
  needsCheck: lotFieldSchemas.needsCheck.optional(),
});
export type LotCreatePayload = z.infer<typeof lotCreatePayloadSchema>;

/** Yeni ürün (barkodla tur modunda eklenen; kimlik mutasyonun `productId` alanında). */
export const productCreatePayloadSchema = z.object({
  catalogItemId: uuid.nullable(),
  brand: z.string().trim().max(80).nullable(),
  name: z.string().trim().min(1, "Ürün adı gerekli.").max(120),
  barcode: z.string().regex(EAN_PATTERN, "Barkod 8–14 haneli olmalı.").nullable(),
  packSize: z.number().finite().positive().max(1_000_000).nullable(),
  packUnit: z.string().trim().min(1).max(10).nullable(),
  imageUrl: z
    .string()
    .max(500)
    .nullable()
    .refine((s) => s === null || isAllowedImageUrl(s), "Görsel adresi kabul edilmedi."),
  source: z.enum(["manual", "openfoodfacts"]),
  /** Paket kalorisi (kcal; etiketten ya da Open Food Facts'ten). Eski istemciler göndermez. */
  kcalPerPack: z.number().finite().positive().max(200_000).nullish(),
  /** Gaz kartuşu valf tipi (lib/engine/valve.ts). Eski istemciler göndermez. */
  valveType: z.enum(VALVE_TYPES).nullish(),
});
export type ProductCreatePayload = z.infer<typeof productCreatePayloadSchema>;

/* ------------------------------------------------------------------ */
/* Mutasyonlar                                                         */
/* ------------------------------------------------------------------ */

const mutationBase = {
  /** Mutasyon kimliği (UUID): yanıtta `applied` / `rejected` ile eşleşir. */
  id: uuid,
  /** İstemcide yapıldığı an (lastVerifiedAt bu ana yazılır; sunucu makul aralığa kırpar). */
  at: isoDateTime,
};

export const lotCreateMutationSchema = z.object({
  ...mutationBase,
  entity: z.literal("lot"),
  op: z.literal("create"),
  lotId: uuid,
  patch: lotCreatePayloadSchema,
  /**
   * Stoğa yeni giren ürün: alışveriş listesindeki karşılığı işaretlenir. Var olan lotu tarihe göre bölerken
   * gönderilmez (stok artmaz). Eski istemciler de göndermez.
   */
  settleList: z.boolean().optional(),
});

export const lotUpdateMutationSchema = z.object({
  ...mutationBase,
  entity: z.literal("lot"),
  op: z.literal("update"),
  lotId: uuid,
  patch: lotPatchPayloadSchema,
  /** İstemcinin değişikliği yaparken gördüğü sunucu sürümü (alan bazında birleştirme için). */
  baseVersion: z.number().int().min(0).nullable(),
  /** Geçmişte gösterilecek işlem türü (varsayılan "sync": "Tur modunda güncellendi"). */
  action: z.enum(LOT_SYNC_ACTIONS).optional(),
});

export const productCreateMutationSchema = z.object({
  ...mutationBase,
  entity: z.literal("product"),
  op: z.literal("create"),
  productId: uuid,
  patch: productCreatePayloadSchema,
});

export const syncMutationSchema = z.discriminatedUnion("entity", [
  z.discriminatedUnion("op", [lotCreateMutationSchema, lotUpdateMutationSchema]),
  productCreateMutationSchema,
]);

export type LotCreateMutation = z.infer<typeof lotCreateMutationSchema>;
export type LotUpdateMutation = z.infer<typeof lotUpdateMutationSchema>;
export type ProductCreateMutation = z.infer<typeof productCreateMutationSchema>;
export type SyncMutation = z.infer<typeof syncMutationSchema>;

/** Mutasyonun ilgilendirdiği lot (ürün mutasyonlarında null). */
export function mutationLotId(m: SyncMutation): string | null {
  return m.entity === "lot" ? m.lotId : null;
}

/* ------------------------------------------------------------------ */
/* İstek / yanıt                                                       */
/* ------------------------------------------------------------------ */

/**
 * Zarf doğrulaması. Mutasyonlar burada yalnızca "nesne" olarak denetlenir; her biri sunucuda ayrı ayrı
 * `syncMutationSchema` ile doğrulanır ve geçersiz olan tüm isteği değil yalnızca kendisini düşürür
 * (`rejected`), böylece tek bozuk kayıt kuyruğu sonsuza dek tıkamaz.
 */
export const syncRequestSchema = z.object({
  /** Kuyruğun ait olduğu hane. Verilmezse çerezdeki (etkin) hane kullanılır. */
  householdId: uuid.optional(),
  /** Son başarılı senkronun `serverTime` değeri; null → tam görüntü. */
  since: isoDateTime.nullable(),
  mutations: z.array(z.record(z.string(), z.unknown())).max(SYNC_MAX_MUTATIONS),
  /** false → yalnızca gönder (başka bir hanenin kuyruğunu boşaltırken). Varsayılan true. */
  pull: z.boolean().optional(),
});
export type SyncRequest = z.infer<typeof syncRequestSchema>;

/** İstemciye giden lot (Dexie'de de bu biçimde saklanır). Tarih-saatler ISO dizgisidir. */
export interface SyncLot {
  id: string;
  catalogItemId: string;
  productId: string | null;
  locationId: string | null;
  quantity: number;
  unit: string;
  dateType: DateType;
  expiresOn: string | null;
  datePrecision: DatePrecision | null;
  status: LotStatus;
  openedOn: string | null;
  useWithinDaysAfterOpen: number | null;
  acquiredOn: string | null;
  note: string | null;
  needsCheck: boolean;
  lastVerifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface SyncLocation {
  id: string;
  name: string;
  /** QR etiketindeki gizli belirteç: etiket çevrimdışı da çözülebilsin diye. */
  qrToken: string;
  sort: number;
}

export interface SyncCatalogItem {
  id: string;
  slug: string;
  name: string;
  category: string;
  unit: string;
  dateTypeDefault: "STT" | "TETT" | "SKT" | "none";
  packSize: number | null;
  packUnit: string | null;
  /** null = genel katalog; dolu = haneye özel kalem */
  householdId: string | null;
  sort: number;
}

export interface SyncProduct {
  id: string;
  catalogItemId: string | null;
  householdId: string | null;
  brand: string | null;
  name: string;
  barcode: string | null;
  packSize: number | null;
  packUnit: string | null;
  imageUrl: string | null;
  source: "manual" | "openfoodfacts" | "import";
  updatedAt: string;
}

export interface SyncChanges {
  /** true → diziler eksiksiz görüntüdür; istemci yerel tabloları bunlarla değiştirir. */
  full: boolean;
  lots: SyncLot[];
  /** Konumlar her yanıtta eksiksiz gönderilir (az sayıda; silinen konum ve QR çözümü için). */
  locations: SyncLocation[];
  catalog: SyncCatalogItem[];
  products: SyncProduct[];
}

export interface SyncConflict {
  mutationId: string;
  lotId: string;
  /** Başka bir kullanıcının da değiştirdiği alanlar (son yazan kazandı: bu mutasyon). */
  fields: string[];
}

export interface SyncRejection {
  mutationId: string;
  lotId: string | null;
  productId: string | null;
  /** Kullanıcıya gösterilebilir Türkçe neden */
  error: string;
}

export interface SyncResponse {
  householdId: string;
  applied: string[];
  conflicts: SyncConflict[];
  rejected: SyncRejection[];
  /** Eklenen lotlar yüzünden işaretlenen ya da azalan alışveriş listesi satırları (yoksa gönderilmez) */
  settled?: SettledListItem[];
  changes: SyncChanges;
  serverTime: string;
}

export type SyncErrorCode =
  | "unauthenticated"
  | "not_member"
  | "read_only"
  | "invalid_request"
  | "unsupported_media_type"
  | "forbidden_origin"
  | "unavailable"
  | "server_error";

export interface SyncErrorBody {
  error: string;
  code: SyncErrorCode;
  /** 503'te: hata öncesinde uygulanmış mutasyonlar (istemci bunları kuyruktan düşebilir). */
  applied?: string[];
  issues?: { path: string; message: string }[];
}

export function emptyChanges(): SyncChanges {
  return { full: false, lots: [], locations: [], catalog: [], products: [] };
}
