/**
 * "Lotlar" sayfası gidiş-dönüş (SPEC §5.11): dışa aktar → yeni haneye içe aktar → lotlar konum,
 * tarih, durum ve ürünüyle aynı; aynı dosya tekrar içe aktarılınca çoğaltma yok.
 */
import type { PGlite } from "@electric-sql/pglite";
import ExcelJS from "exceljs";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { collectExportData } from "@/lib/export/collect";
import type { ExportLot } from "@/lib/export/types";
import { buildExportWorkbook } from "@/lib/export/xlsx";
import { applyImport, loadImportCatalog } from "@/lib/import/apply";
import { parseLotPrecision, parseLotStatus } from "@/lib/import/plan-lots";
import { planImport } from "@/lib/import/plan";
import type { ParsedImportFile } from "@/lib/import/types";
import { readWorkbook } from "@/lib/import/xlsx";
import { createImportTestDb, makeHouseholdFixture } from "./db";

const TODAY = "2026-12-09";

let db: Db;
let client: PGlite;
let a: Awaited<ReturnType<typeof makeHouseholdFixture>>;
let b: Awaited<ReturnType<typeof makeHouseholdFixture>>;
let exported: ExportLot[];
let parsed: ParsedImportFile;

async function globalId(slug: string) {
  const [row] = await db
    .select({ id: schema.catalogItem.id })
    .from(schema.catalogItem)
    .where(and(eq(schema.catalogItem.slug, slug), isNull(schema.catalogItem.householdId)));
  return row.id;
}

/** Karşılaştırma için lotun hane kimliğinden bağımsız özeti */
const shape = (lots: ExportLot[]) =>
  lots
    .map((l) => [l.itemName, l.productName, l.quantity, l.unit, l.dateType, l.expiresOn, l.precision, l.location, l.status, l.note].join("|"))
    .sort();

async function importInto(hh: typeof a, file: ParsedImportFile) {
  const catalog = await loadImportCatalog(db, hh.householdId);
  const plan = planImport({ listRows: file.listRows, orderRows: file.orderRows, lotRows: file.lotRows, catalog });
  const report = await applyImport(
    db,
    { householdId: hh.householdId, userId: hh.userId, planId: hh.planId, today: TODAY, defaultLocationId: hh.locationId },
    plan,
  );
  return { plan, report };
}

beforeAll(async () => {
  ({ db, client } = await createImportTestDb());
  a = await makeHouseholdFixture(db);
  b = await makeHouseholdFixture(db);

  const [bodrum] = await db.insert(schema.location).values({ householdId: a.householdId, name: "Bodrum", qrToken: "qr-bodrum-a" }).returning();
  const [own] = await db
    .insert(schema.catalogItem)
    .values({ householdId: a.householdId, slug: "h-cay-ve-kahve", name: "Çay ve kahve", category: "Gıda", unit: "kg", dateTypeDefault: "TETT", sort: 9000 })
    .returning();
  const water = await globalId("icme-suyu");
  const [erikli] = await db
    .insert(schema.product)
    .values({ householdId: a.householdId, catalogItemId: water, brand: "Erikli", name: "Damacana 19 L", source: "manual" })
    .returning();
  const base = { householdId: a.householdId, createdBy: a.userId, updatedBy: a.userId };
  await db.insert(schema.lot).values([
    // Aynı kalemde iki özdeş lot: ikisi de gelmeli, tekrar içe aktarmada ikisi de eşleşmeli
    { ...base, catalogItemId: water, productId: erikli.id, locationId: a.locationId, quantity: 19, unit: "L", dateType: "TETT", expiresOn: "2027-08-31", datePrecision: "month", note: "Damacana" },
    { ...base, catalogItemId: water, productId: erikli.id, locationId: a.locationId, quantity: 19, unit: "L", dateType: "TETT", expiresOn: "2027-08-31", datePrecision: "month", note: "Damacana" },
    { ...base, catalogItemId: water, locationId: bodrum.id, quantity: 5, unit: "L", dateType: "TETT", expiresOn: "2027-03-15", datePrecision: "day", status: "opened" },
    { ...base, catalogItemId: await globalId("pil-aa"), locationId: bodrum.id, quantity: 8, unit: "adet", dateType: "SKT", expiresOn: "2030-12-31", datePrecision: "year" },
    { ...base, catalogItemId: await globalId("powerbank"), locationId: null, quantity: 1, unit: "adet", dateType: "none" },
    { ...base, catalogItemId: own.id, locationId: a.locationId, quantity: 0.5, unit: "kg", dateType: "TETT", expiresOn: "2026-10-31", datePrecision: "month", status: "consumed" },
  ]);

  const data = await collectExportData(db, a.householdId, TODAY, a.planId);
  exported = data.lots;
  parsed = await readWorkbook(await buildExportWorkbook(data));
}, 60_000);

afterAll(async () => {
  await client?.close();
});

describe("Lotlar sayfası okuma", () => {
  it("dışa aktarılan Lotlar sayfası ayrı okunur, sipariş sanılmaz", () => {
    expect(parsed.lotsSheet).toBe("Lotlar");
    expect(parsed.ordersSheet).toBe("Siparişler");
    expect(parsed.lotRows).toHaveLength(6);
    expect(parsed.orderRows).toEqual([]);
    expect(parsed.lotRows!.find((r) => r.location === "Bodrum" && r.unit === "L")).toMatchObject({
      item: "İçme suyu",
      quantity: 5,
      dateType: "TETT",
      date: "15 Mar 2027",
      precision: "Gün",
      status: "Açıldı",
    });
  });

  it("Siparişler sayfası yoksa Lotlar sayfası sipariş olarak okunmaz", async () => {
    const wb = new ExcelJS.Workbook();
    const list = wb.addWorksheet("Liste");
    list.addRow(["Kategori", "Ürün", "Miktar (14 gün)"]);
    list.addRow(["Su", "İçme suyu", "40 L"]);
    const lots = wb.addWorksheet("Lotlar");
    lots.addRow(["Kalem", "Ürün", "Miktar", "Birim", "Tarih türü", "Tarih", "Hassasiyet", "Konum", "Durum", "Not"]);
    lots.addRow(["İçme suyu", "", 10, "L", "TETT", "Ağu 2027", "Ay", "Kiler", "Stokta", ""]);
    const file = await readWorkbook(Buffer.from(await wb.xlsx.writeBuffer()));
    expect(file.ordersSheet).toBeNull();
    expect(file.orderRows).toEqual([]);
    expect(file.lotRows).toHaveLength(1);
  });

  it("etiketler", () => {
    expect(parseLotStatus("Çantada")).toBe("in_bag");
    expect(parseLotStatus("Tüketildi")).toBe("consumed");
    expect(parseLotStatus("???")).toBeNull();
    expect(parseLotPrecision("Yıl")).toBe("year");
  });
});

describe("gidiş-dönüş", () => {
  it("yeni haneye içe aktarınca lotlar aynı (konum, tarih, durum, ürün)", async () => {
    const { plan, report } = await importInto(b, parsed);
    expect(plan.lots.every((l) => l.action === "create")).toBe(true);
    expect(plan.summary.sheetLots).toBe(6);
    // Liste satırlarının kendi lot önerisi Lotlar sayfasıyla değiştirildi
    expect(plan.rows.filter((r) => r.lot)).toEqual([]);
    expect(plan.rows.find((r) => r.slug === "icme-suyu")?.lotsFromSheet).toBe(3);
    expect(report).toMatchObject({ lotsCreated: 6, lotsSkipped: 0, locationsCreated: 1, productsCreated: 1 });

    const back = await collectExportData(db, b.householdId, TODAY, b.planId);
    expect(shape(back.lots)).toEqual(shape(exported));

    // Konumsuz lot konumsuz kalır; stoktaki lotlara kalemin kontrol görevi kurulur
    const lots = await db.select().from(schema.lot).where(eq(schema.lot.householdId, b.householdId));
    expect(lots.find((l) => l.unit === "adet" && l.dateType === "none")?.locationId).toBeNull();
    const checks = await db.select().from(schema.check).where(eq(schema.check.householdId, b.householdId));
    expect(checks.map((c) => c.kind).sort()).toEqual(["battery_test", "kit_review", "kit_review", "kit_review", "recharge"]);
    expect(checks.find((c) => c.kind === "recharge")).toMatchObject({ intervalDays: 90, nextDueOn: "2027-03-09" });
    expect(report.checksCreated).toBe(5);
  });

  it("aynı dosya tekrar içe aktarılınca lot, konum ve ürün çoğalmaz", async () => {
    const count = async (hh: string) => ({
      lots: (await db.select().from(schema.lot).where(eq(schema.lot.householdId, hh))).length,
      locations: (await db.select().from(schema.location).where(eq(schema.location.householdId, hh))).length,
      products: (await db.select().from(schema.product).where(eq(schema.product.householdId, hh))).length,
      checks: (await db.select().from(schema.check).where(eq(schema.check.householdId, hh))).length,
    });
    for (const hh of [b, a]) {
      const before = await count(hh.householdId);
      const { report } = await importInto(hh, parsed);
      expect(report, hh === a ? "kaynak hane" : "yeni hane").toMatchObject({ lotsCreated: 0, lotsSkipped: 6, locationsCreated: 0, productsCreated: 0 });
      expect(await count(hh.householdId)).toEqual(before);
    }
  });

  it("çözülemeyen kalem atlanır ve önizlemede görünür", async () => {
    const catalog = await loadImportCatalog(db, b.householdId);
    const plan = planImport({
      listRows: [],
      lotRows: [
        { rowNumber: 2, item: "Zzzz bilinmeyen şey", product: null, quantity: 1, unit: "adet", dateType: null, date: null, precision: null, location: null, status: null, note: null },
        { rowNumber: 3, item: "Pil AA", product: null, quantity: "4 adet", unit: null, dateType: null, date: "2031", precision: null, location: "Kiler", status: "Çantada", note: null },
      ],
      catalog,
    });
    expect(plan.lots[0]).toMatchObject({ action: "skip", reason: expect.stringMatching(/bulunamadı/) });
    expect(plan.lots[1]).toMatchObject({
      action: "create",
      catalogSlug: "pil-aa",
      matchedVia: "catalog",
      quantity: 4,
      unit: "adet",
      dateType: "SKT",
      expiresOn: "2031-12-31",
      precision: "year",
      status: "in_bag",
    });
    expect(plan.summary).toMatchObject({ sheetLots: 1, lots: 1 });
  });
});
