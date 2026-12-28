/**
 * Aile acil durum kartı: okuma, kaydetme, deprem hazırlığı bağlamı ve kişisel veri dışa aktarımı.
 * Next.js'e bağlı değildir. Kart kişisel veri içerir (telefonlar, adlar): günlüğe yazılmaz.
 */
import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db/client";
import { catalogItem, familyCard, location, lot, product } from "@/lib/db/schema";
import {
  CONTACTS_MAX,
  emptyFamilyCard,
  type FamilyCardChecks,
  type FamilyCardData,
  NUMBERS_MAX,
  type QuakeContext,
  type QuakeCheckId,
} from "@/lib/family-card/types";
import { productTitle } from "@/lib/inventory/title";
import { storageRisks } from "@/lib/season/sensitivities";

/* ------------------------------------------------------------------ */
/* Doğrulama                                                           */
/* ------------------------------------------------------------------ */

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `En fazla ${max} karakter.`)
    .nullish()
    .transform((s) => (s ? s : null));

const PHONE_RE = /^[+\d][\d\s()./-]{2,29}$/;
const phone = z
  .string()
  .trim()
  .max(30, "Telefon en fazla 30 karakter.")
  .refine((s) => s === "" || PHONE_RE.test(s), "Telefon numarası yalnızca rakam, boşluk, +, -, ( ) içerebilir.");

export const familyCardInputSchema = z.object({
  assemblyArea: optText(300),
  meetingPoint: optText(300),
  outOfAreaName: optText(100),
  outOfAreaPhone: phone.nullish().transform((s) => (s ? s : null)),
  contacts: z
    .array(
      z.object({
        name: z.string().trim().min(1, "Kişinin adını yazın.").max(100),
        phone: phone.refine((s) => s !== "", "Telefon numarasını yazın."),
        relation: z
          .string()
          .trim()
          .max(60)
          .optional()
          .transform((s) => (s ? s : undefined)),
      }),
    )
    .max(CONTACTS_MAX, `En fazla ${CONTACTS_MAX} kişi.`),
  gasValve: optText(200),
  waterValve: optText(200),
  fuseBox: optText(200),
  importantNumbers: z
    .array(
      z.object({
        label: z.string().trim().min(1, "Numaranın adını yazın.").max(100),
        number: phone.refine((s) => s !== "", "Numarayı yazın."),
      }),
    )
    .max(NUMBERS_MAX, `En fazla ${NUMBERS_MAX} numara.`),
  notes: optText(2000),
});
export type FamilyCardInput = z.input<typeof familyCardInputSchema>;

/* ------------------------------------------------------------------ */
/* Okuma / yazma                                                       */
/* ------------------------------------------------------------------ */

type Row = typeof familyCard.$inferSelect;

function toData(row: Row | undefined): FamilyCardData {
  if (!row) return emptyFamilyCard();
  return {
    assemblyArea: row.assemblyArea,
    meetingPoint: row.meetingPoint,
    outOfAreaName: row.outOfAreaName,
    outOfAreaPhone: row.outOfAreaPhone,
    contacts: row.contacts ?? [],
    gasValve: row.gasValve,
    waterValve: row.waterValve,
    fuseBox: row.fuseBox,
    importantNumbers: row.importantNumbers ?? [],
    notes: row.notes,
    checks: row.checks ?? {},
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Hanenin kartı; hiç kaydedilmediyse boş kart. */
export async function getFamilyCard(db: Db, householdId: string): Promise<FamilyCardData> {
  const [row] = await db.select().from(familyCard).where(eq(familyCard.householdId, householdId));
  return toData(row);
}

/** Kartı kaydeder (yoksa oluşturur). Elle işaretlenen deprem maddeleri korunur. */
export async function saveFamilyCard(db: Db, householdId: string, userId: string, input: unknown): Promise<FamilyCardData> {
  const v = familyCardInputSchema.parse(input);
  const values = { ...v, updatedBy: userId };
  const [row] = await db
    .insert(familyCard)
    .values({ householdId, ...values })
    .onConflictDoUpdate({ target: familyCard.householdId, set: { ...values, updatedAt: new Date() } })
    .returning();
  return toData(row);
}

const CHECK_IDS: readonly QuakeCheckId[] = ["anchorFurniture", "knowGasValve", "bagNearExit"];

/** Deprem hazırlığı maddesini işaretler / kaldırır. */
export async function setFamilyCardCheck(db: Db, householdId: string, userId: string, id: QuakeCheckId, done: boolean): Promise<FamilyCardChecks> {
  if (!CHECK_IDS.includes(id)) throw new Error("Bilinmeyen madde");
  return db.transaction(async (tx) => {
    const [row] = await tx.select({ checks: familyCard.checks }).from(familyCard).where(eq(familyCard.householdId, householdId)).for("update");
    const checks: FamilyCardChecks = { ...(row?.checks ?? {}), [id]: done };
    await tx
      .insert(familyCard)
      .values({ householdId, checks, updatedBy: userId })
      .onConflictDoUpdate({ target: familyCard.householdId, set: { checks, updatedBy: userId, updatedAt: new Date() } });
    return checks;
  });
}

/* ------------------------------------------------------------------ */
/* Deprem hazırlığı bağlamı                                            */
/* ------------------------------------------------------------------ */

/** Üst raftaki ağır ürünler (katalog `heavy` + konum `isHigh`), yüksek konumlar ve çantanın yeri. */
export async function getQuakeContext(db: Db, householdId: string): Promise<QuakeContext> {
  const locations = await db
    .select({ id: location.id, name: location.name, heated: location.heated, winterMinC: location.winterMinC, summerMaxC: location.summerMaxC, sunlight: location.sunlight, humidity: location.humidity, isHigh: location.isHigh })
    .from(location)
    .where(eq(location.householdId, householdId))
    .orderBy(asc(location.sort), asc(location.name));
  const byId = new Map(locations.map((l) => [l.id, l]));
  const rows = await db
    .select({
      locationId: lot.locationId,
      status: lot.status,
      itemName: catalogItem.name,
      sensitivities: catalogItem.sensitivities,
      maxStorageC: catalogItem.maxStorageC,
      brand: product.brand,
      productName: product.name,
    })
    .from(lot)
    .innerJoin(catalogItem, eq(catalogItem.id, lot.catalogItemId))
    .leftJoin(product, eq(product.id, lot.productId))
    .where(and(eq(lot.householdId, householdId), inArray(lot.status, ["active", "opened", "in_bag"])));

  const heavyHigh: QuakeContext["heavyHigh"] = [];
  const seen = new Set<string>();
  const bagLocations = new Set<string>();
  let hasBag = false;
  for (const r of rows) {
    const loc = r.locationId ? byId.get(r.locationId) : undefined;
    if (r.status === "in_bag") {
      hasBag = true;
      if (loc) bagLocations.add(loc.name);
    }
    if (!loc) continue;
    const risks = storageRisks({ sensitivities: r.sensitivities ?? [], maxStorageC: r.maxStorageC }, loc, null);
    if (!risks.some((x) => x.kind === "heavy")) continue;
    const title = r.productName ? productTitle({ brand: r.brand, name: r.productName }) : r.itemName;
    const key = `${title}\u0000${loc.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    heavyHigh.push({ title, location: loc.name });
  }
  return {
    heavyHigh,
    highLocations: locations.filter((l) => l.isHigh).map((l) => l.name),
    bagLocations: [...bagLocations],
    hasBag,
  };
}

/* ------------------------------------------------------------------ */
/* Kişisel veri dışa aktarımı                                          */
/* ------------------------------------------------------------------ */

/**
 * Kişisel veri dışa aktarımı (PRIVACY) için: hanenin aile kartı, düz JSON. Kart hiç kaydedilmediyse null.
 * Çağıran, kullanıcının bu haneye üye olduğunu doğrulamış olmalıdır.
 */
export async function loadFamilyCardForExport(
  db: Db,
  householdId: string,
): Promise<(Omit<FamilyCardData, "updatedAt"> & { updatedAt: string; createdAt: string; updatedBy: string | null }) | null> {
  const [row] = await db.select().from(familyCard).where(eq(familyCard.householdId, householdId));
  if (!row) return null;
  const data = toData(row);
  return { ...data, updatedAt: row.updatedAt.toISOString(), createdAt: row.createdAt.toISOString(), updatedBy: row.updatedBy };
}
