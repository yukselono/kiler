/**
 * Lot (stok partisi) işlemleri: ekle/güncelle, taşı, tüket. Her değişiklik audit_log'a yazılır
 * (kim, ne zaman, ne değişti) ve `version` artar (çevrimdışı senkron için).
 * Tüketilen/atılan lotların açık uyarıları kendiliğinden çözülür (AC-ALR-05).
 */
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { addDays, todayInTz } from "@/lib/dates";
import type { Db } from "@/lib/db/client";
import { alert, auditLog, catalogItem, catalogPref, check, location, type Lot, lot, product } from "@/lib/db/schema";
import { optionalIsoDate } from "@/lib/schemas";
import { isHttpUrl } from "@/lib/security/url";

export const lotFields = {
  catalogItemId: z.string().uuid(),
  productId: z.string().uuid().nullish(),
  locationId: z.string().uuid().nullish(),
  quantity: z.number().min(0).max(1_000_000),
  unit: z.string().trim().min(1).max(20),
  dateType: z.enum(["STT", "TETT", "SKT", "check", "none"]),
  expiresOn: optionalIsoDate,
  datePrecision: z.enum(["day", "month", "year"]).nullish(),
  status: z.enum(["active", "opened", "consumed", "discarded", "donated", "in_bag"]),
  openedOn: optionalIsoDate,
  useWithinDaysAfterOpen: z.number().int().min(0).max(3650).nullish(),
  acquiredOn: optionalIsoDate,
  price: z.number().min(0).max(10_000_000).nullish(),
  note: z.string().trim().max(500).nullish(),
  needsCheck: z.boolean(),
};

/** Tam lot girdisi (yeni lot) */
export const lotCreateSchema = z.object({
  id: z.string().uuid().optional(),
  ...lotFields,
  quantity: lotFields.quantity.default(1),
  dateType: lotFields.dateType.default("none"),
  status: lotFields.status.default("active"),
  needsCheck: lotFields.needsCheck.default(false),
  orderLineId: z.string().uuid().nullish(),
});
export type LotCreateInput = z.input<typeof lotCreateSchema>;

/** Lotla birlikte oluşturulacak yeni ürün (envanter formu). Boş barkod ve bağlantı null olur. */
export const newProductSchema = z
  .object({
    brand: z.string().trim().max(80, "Marka en fazla 80 karakter olabilir.").nullish(),
    name: z.string().trim().min(1, "Ürün adı gerekli.").max(120, "Ürün adı en fazla 120 karakter olabilir."),
    barcode: z
      .string()
      .trim()
      .regex(/^\d{8,14}$/, "Barkod 8–14 haneli olmalı.")
      .nullish()
      .or(z.literal("").transform(() => null)),
    packSize: z.number().positive("Paket boyutu sıfırdan büyük olmalı.").max(1_000_000, "Paket boyutu çok büyük.").nullish(),
    packUnit: z.string().trim().max(10, "Paket birimi en fazla 10 karakter olabilir.").nullish(),
    url: z
      .string()
      .trim()
      .max(500, "Bağlantı en fazla 500 karakter olabilir.")
      .refine((s) => s === "" || isHttpUrl(s), "Bağlantı http:// ya da https:// ile başlayan geçerli bir adres olmalı.")
      .transform((s) => s || null)
      .nullish(),
  })
  .nullish();
export type NewProductInput = z.input<typeof newProductSchema>;

/** Kısmi güncelleme (alan bazında) */
export const lotPatchSchema = z.object(lotFields).partial();
export type LotPatch = z.input<typeof lotPatchSchema>;

const PATCHABLE = Object.keys(lotFields) as (keyof typeof lotFields)[];

export const INACTIVE_STATUSES = ["consumed", "discarded", "donated"] as const;

async function audit(
  db: Db,
  householdId: string,
  userId: string | null,
  entityId: string,
  action: string,
  change: Record<string, unknown>,
  version: number | null,
) {
  await db.insert(auditLog).values({ householdId, userId, entity: "lot", entityId, action, change, version });
}

async function assertRefs(db: Db, householdId: string, refs: { catalogItemId?: string | null; locationId?: string | null; productId?: string | null }) {
  if (refs.catalogItemId) {
    const [c] = await db
      .select({ id: catalogItem.id, householdId: catalogItem.householdId })
      .from(catalogItem)
      .where(eq(catalogItem.id, refs.catalogItemId));
    if (!c || (c.householdId && c.householdId !== householdId)) throw new Error("Katalog kalemi bulunamadı.");
  }
  if (refs.locationId) {
    const [l] = await db
      .select({ id: location.id })
      .from(location)
      .where(and(eq(location.id, refs.locationId), eq(location.householdId, householdId)));
    if (!l) throw new Error("Konum bulunamadı.");
  }
  if (refs.productId) {
    const [p] = await db
      .select({ id: product.id, householdId: product.householdId })
      .from(product)
      .where(eq(product.id, refs.productId));
    if (!p || (p.householdId && p.householdId !== householdId)) throw new Error("Ürün bulunamadı.");
  }
}

export async function getLot(db: Db, householdId: string, lotId: string): Promise<Lot | null> {
  const [row] = await db
    .select()
    .from(lot)
    .where(and(eq(lot.id, lotId), eq(lot.householdId, householdId)));
  return row ?? null;
}

/** Yeni lot oluşturur (id istemcide üretilebilir: çevrimdışı eklenen lotlar çakışmaz). */
export async function createLot(db: Db, householdId: string, userId: string | null, raw: LotCreateInput): Promise<Lot> {
  const input = lotCreateSchema.parse(raw);
  await assertRefs(db, householdId, input);
  if (input.id) {
    const existing = await getLot(db, householdId, input.id);
    if (existing) return existing; // tekrar gönderilen çevrimdışı işlem
  }
  const [row] = await db
    .insert(lot)
    .values({
      ...(input.id ? { id: input.id } : {}),
      householdId,
      catalogItemId: input.catalogItemId,
      productId: input.productId ?? null,
      locationId: input.locationId ?? null,
      quantity: input.quantity,
      unit: input.unit,
      dateType: input.dateType,
      expiresOn: input.expiresOn ?? null,
      datePrecision: input.expiresOn ? (input.datePrecision ?? "day") : null,
      status: input.status,
      openedOn: input.openedOn ?? null,
      useWithinDaysAfterOpen: input.useWithinDaysAfterOpen ?? null,
      acquiredOn: input.acquiredOn ?? null,
      price: input.price ?? null,
      note: input.note ?? null,
      needsCheck: input.needsCheck,
      orderLineId: input.orderLineId ?? null,
      createdBy: userId,
      updatedBy: userId,
      lastVerifiedAt: new Date(),
    })
    .returning();
  await audit(db, householdId, userId, row.id, "create", { ...input }, row.version);
  await ensureLotCheck(db, householdId, row);
  return row;
}

/**
 * Yeni ürünle birlikte lot oluşturur (envanter formu). Girdiler ve başvurular (kalem, konum) ürün yazılmadan
 * önce doğrulanır; ürün ve lot tek işlemde yazılır: lot oluşturulamazsa ürün de kalmaz (yetim ürün olmaz).
 * Ürün verilmezse `createLot` ile aynıdır.
 */
export async function createLotWithProduct(
  db: Db,
  householdId: string,
  userId: string | null,
  raw: LotCreateInput,
  rawProduct?: NewProductInput,
): Promise<Lot> {
  const input = lotCreateSchema.parse(raw);
  const np = newProductSchema.parse(rawProduct);
  if (!np) return createLot(db, householdId, userId, input);
  await assertRefs(db, householdId, { catalogItemId: input.catalogItemId, locationId: input.locationId });
  if (input.id) {
    const existing = await getLot(db, householdId, input.id);
    if (existing) return existing; // tekrar gönderilen istek: ikinci ürün oluşturulmaz
  }
  return db.transaction(async (tx) => {
    const [p] = await tx
      .insert(product)
      .values({
        householdId,
        catalogItemId: input.catalogItemId,
        brand: np.brand ?? null,
        name: np.name,
        barcode: np.barcode ?? null,
        packSize: np.packSize ?? null,
        packUnit: np.packUnit ?? null,
        url: np.url ?? null,
        source: "manual",
      })
      .returning({ id: product.id });
    return createLot(tx, householdId, userId, { ...input, productId: p.id });
  });
}

/**
 * Alan bazında güncelleme. `baseVersion` verilirse ve sunucudaki sürüm daha yeniyse
 * yalnızca gönderilen alanlar yazılır (diğer alanlardaki değişiklikler korunur);
 * aynı alan başkası tarafından değiştirildiyse son yazan kazanır ve çakışma döner.
 */
export async function updateLot(
  db: Db,
  householdId: string,
  userId: string | null,
  lotId: string,
  rawPatch: LotPatch,
  opts: { baseVersion?: number; action?: string; at?: Date } = {},
): Promise<{ lot: Lot; conflicts: string[] }> {
  const patch = lotPatchSchema.parse(rawPatch);
  const current = await getLot(db, householdId, lotId);
  if (!current) throw new Error("Lot bulunamadı.");
  await assertRefs(db, householdId, { catalogItemId: patch.catalogItemId, locationId: patch.locationId, productId: patch.productId });

  const conflicts: string[] = [];
  if (opts.baseVersion != null && opts.baseVersion < current.version) {
    // Sürüm eskiyse: aynı alanlar başkası tarafından değiştirilmiş mi?
    const changes = await db
      .select({ change: auditLog.change, version: auditLog.version })
      .from(auditLog)
      .where(and(eq(auditLog.householdId, householdId), eq(auditLog.entity, "lot"), eq(auditLog.entityId, lotId)));
    const touched = new Set<string>();
    for (const c of changes) {
      if ((c.version ?? 0) > opts.baseVersion) for (const k of Object.keys(c.change ?? {})) touched.add(k);
    }
    for (const k of Object.keys(patch)) if (touched.has(k)) conflicts.push(k);
  }

  const set: Record<string, unknown> = {};
  const diff: Record<string, unknown> = {};
  for (const key of PATCHABLE) {
    if (!(key in patch)) continue;
    const value = (patch as Record<string, unknown>)[key] ?? null;
    if (JSON.stringify((current as Record<string, unknown>)[key] ?? null) !== JSON.stringify(value)) {
      set[key] = value;
      diff[key] = { from: (current as Record<string, unknown>)[key] ?? null, to: value };
    }
  }
  if ("expiresOn" in set) {
    if (set.expiresOn == null) set.datePrecision = null;
    else if (!("datePrecision" in patch)) set.datePrecision = current.datePrecision ?? "day";
  }
  if (set.status === "opened" && !current.openedOn && !("openedOn" in set)) set.openedOn = isoToday(opts.at);

  if (Object.keys(set).length === 0) {
    // Değişiklik yok: yine de "doğrulandı" say (tur modu)
    const [row] = await db
      .update(lot)
      .set({ lastVerifiedAt: opts.at ?? new Date() })
      .where(eq(lot.id, lotId))
      .returning();
    return { lot: row, conflicts };
  }

  const [row] = await db
    .update(lot)
    .set({
      ...set,
      updatedBy: userId,
      lastVerifiedAt: opts.at ?? new Date(),
      version: sql`${lot.version} + 1`,
    })
    .where(eq(lot.id, lotId))
    .returning();
  await audit(db, householdId, userId, lotId, opts.action ?? "update", diff, row.version);

  if (set.status && INACTIVE_STATUSES.includes(set.status as (typeof INACTIVE_STATUSES)[number])) {
    await resolveLotAlerts(db, householdId, lotId);
  }
  if ("expiresOn" in set || "dateType" in set) {
    // Tarihi değişen lotun eski eşik uyarıları bir sonraki değerlendirmede yeniden üretilir; eskileri kapat.
    await resolveLotAlerts(db, householdId, lotId, ["EXPIRY_SOON", "USE_SOON", "EXPIRED_STT", "EXPIRED_TETT", "EXPIRED_SKT", "NO_DATE"]);
  }
  return { lot: row, conflicts };
}

function isoToday(at?: Date) {
  return todayInTz(undefined, at ?? new Date());
}

export async function moveLot(db: Db, householdId: string, userId: string | null, lotId: string, locationId: string | null) {
  return updateLot(db, householdId, userId, lotId, { locationId }, { action: "move" });
}

/**
 * Tüketim: miktar verilirse o kadar düşer (kalan 0 ise "tüketildi"), verilmezse lotun tamamı tüketilir.
 * `status` ile atıldı/bağışlandı da işaretlenebilir.
 */
export async function consumeLot(
  db: Db,
  householdId: string,
  userId: string | null,
  lotId: string,
  opts: { amount?: number; status?: "consumed" | "discarded" | "donated" } = {},
) {
  const current = await getLot(db, householdId, lotId);
  if (!current) throw new Error("Lot bulunamadı.");
  if (opts.amount != null && opts.amount < current.quantity) {
    return updateLot(db, householdId, userId, lotId, { quantity: round(current.quantity - opts.amount) }, { action: "consume" });
  }
  return updateLot(db, householdId, userId, lotId, { status: opts.status ?? "consumed" }, { action: "consume" });
}

function round(n: number) {
  return Math.round(n * 1000) / 1000;
}

export async function resolveLotAlerts(db: Db, householdId: string, lotId: string, rules?: string[]) {
  await db
    .update(alert)
    .set({ state: "resolved", resolvedAt: new Date() })
    .where(
      and(
        eq(alert.householdId, householdId),
        eq(alert.subjectType, "lot"),
        eq(alert.subjectId, lotId),
        ne(alert.state, "resolved"),
        rules?.length ? inArray(alert.rule, rules) : sql`true`,
      ),
    );
}

/** Kalemin bakım türü varsa (powerbank şarjı, pil testi…) lota bağlı kontrol görevi açar. */
export async function ensureLotCheck(db: Db, householdId: string, l: Lot) {
  const [item] = await db.select().from(catalogItem).where(eq(catalogItem.id, l.catalogItemId));
  // Hanenin kontrol sıklığı tercihi katalogdakine üstün gelir
  const [pref] = await db
    .select({ days: catalogPref.checkIntervalDays })
    .from(catalogPref)
    .where(and(eq(catalogPref.householdId, householdId), eq(catalogPref.catalogItemId, l.catalogItemId)));
  const intervalDays = pref?.days ?? item?.checkIntervalDays;
  if (!item?.checkKind || !intervalDays) return;
  const [existing] = await db
    .select({ id: check.id })
    .from(check)
    .where(and(eq(check.householdId, householdId), eq(check.lotId, l.id)));
  if (existing) return;
  const today = isoToday();
  await db.insert(check).values({
    householdId,
    lotId: l.id,
    catalogItemId: item.id,
    locationId: l.locationId,
    kind: item.checkKind,
    intervalDays,
    lastDoneOn: today,
    nextDueOn: addDays(today, intervalDays),
  });
}

/** Kontrol görevini "yapıldı" işaretler ve bir sonraki tarihi kurar. */
export async function completeCheck(db: Db, householdId: string, checkId: string, today: string) {
  const [c] = await db
    .select()
    .from(check)
    .where(and(eq(check.id, checkId), eq(check.householdId, householdId)));
  if (!c) throw new Error("Kontrol görevi bulunamadı.");
  const next = c.intervalDays ? addDays(today, c.intervalDays) : null;
  await db.update(check).set({ lastDoneOn: today, nextDueOn: next }).where(eq(check.id, checkId));
  await db
    .update(alert)
    .set({ state: "resolved", resolvedAt: new Date() })
    .where(and(eq(alert.householdId, householdId), eq(alert.subjectType, "check"), eq(alert.subjectId, checkId), ne(alert.state, "resolved")));
  return next;
}


/* ------------------------------------------------------------------ */
/* Toplu işlem (envanterde çoklu seçim)                                */
/* ------------------------------------------------------------------ */

export const BULK_LOT_MAX = 200;

/** Kullanıcıya gösterilebilecek toplu işlem hatası (sunucu işlemi UserError'a çevirir). */
export class BulkLotError extends Error {}

export const bulkLotSchema = z.object({
  lotIds: z.array(z.uuid()).min(1, "En az bir lot seçin.").max(BULK_LOT_MAX, `Tek seferde en fazla ${BULK_LOT_MAX} lot.`),
  op: z.enum(["move", "consumed", "discarded", "donated"]),
  /** Taşımada hedef konum; null = konumsuz */
  locationId: z.uuid().nullish(),
});
export type BulkLotInput = z.input<typeof bulkLotSchema>;

/** Geri almak için lotun önceki hali */
export interface BulkLotPrev {
  lotId: string;
  status: Lot["status"];
  locationId: string | null;
}

export const bulkRestoreSchema = z
  .array(
    z.object({
      lotId: z.uuid(),
      status: z.enum(["active", "opened", "consumed", "discarded", "donated", "in_bag"]),
      locationId: z.uuid().nullable(),
    }),
  )
  .min(1)
  .max(BULK_LOT_MAX);

/**
 * Seçilen lotları tek işlemde taşır ya da tüketildi / atıldı / bağışlandı işaretler. Zaten stokta olmayan lot
 * tüketilmez, zaten hedef konumdaki lot taşınmaz. Her lot kendi geçmişine yazılır. Değişen lotların önceki hali
 * döner ("Geri al").
 */
export async function bulkUpdateLots(db: Db, householdId: string, userId: string | null, raw: BulkLotInput): Promise<BulkLotPrev[]> {
  const input = bulkLotSchema.parse(raw);
  const ids = [...new Set(input.lotIds)];
  return db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: lot.id, status: lot.status, locationId: lot.locationId })
      .from(lot)
      .where(and(eq(lot.householdId, householdId), inArray(lot.id, ids)));
    if (rows.length !== ids.length) throw new BulkLotError("Seçilen lotların bazıları bulunamadı; sayfayı yenileyin.");
    const target = input.op === "move" ? (input.locationId ?? null) : null;
    if (target) await assertRefs(tx, householdId, { locationId: target });

    const prev: BulkLotPrev[] = [];
    for (const r of rows) {
      if (input.op === "move") {
        if (r.locationId === target) continue;
        await updateLot(tx, householdId, userId, r.id, { locationId: target }, { action: "move" });
      } else {
        if ((INACTIVE_STATUSES as readonly string[]).includes(r.status)) continue;
        await updateLot(tx, householdId, userId, r.id, { status: input.op }, { action: "consume" });
      }
      prev.push({ lotId: r.id, status: r.status, locationId: r.locationId });
    }
    return prev;
  });
}

/** Toplu işlemi geri alır: lotların durumu ve konumu önceki haline döner (sürüm denetimi olmadan). */
export async function restoreLots(db: Db, householdId: string, userId: string | null, raw: BulkLotPrev[]): Promise<number> {
  const prev = bulkRestoreSchema.parse(raw);
  return db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: lot.id })
      .from(lot)
      .where(and(eq(lot.householdId, householdId), inArray(lot.id, prev.map((p) => p.lotId))));
    const own = new Set(rows.map((r) => r.id));
    let n = 0;
    for (const p of prev) {
      if (!own.has(p.lotId)) continue;
      await updateLot(tx, householdId, userId, p.lotId, { status: p.status, locationId: p.locationId });
      n++;
    }
    return n;
  });
}
