/**
 * Uçtan uca: örnek tablo → planImport → applyImport (PGlite) → collectExportData → buildExportWorkbook
 * → readWorkbook → planImport (gidiş-dönüş).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { collectExportData } from "@/lib/export/collect";
import { buildExportCsv, buildExportWorkbook } from "@/lib/export/xlsx";
import type { ExportData } from "@/lib/export/types";
import { applyImport, loadImportCatalog } from "@/lib/import/apply";
import { planImport } from "@/lib/import/plan";
import type { ImportPlan, ImportReport, ParsedImportFile } from "@/lib/import/types";
import { readCsv, readWorkbook } from "@/lib/import/xlsx";
import { SAMPLE_ORDERS, SAMPLE_ORDERS_TOTAL } from "../fixtures/make-sample-sheet";
import { createImportTestDb, makeHouseholdFixture } from "./db";

const FIXTURE = path.resolve(__dirname, "../fixtures/kiler-ornek.xlsx");
const TODAY = "2026-12-09";

let db: Db;
let client: PGlite;
let ctx: Awaited<ReturnType<typeof makeHouseholdFixture>>;
let parsed: ParsedImportFile;
let plan: ImportPlan;
let report: ImportReport;
const ids = new Map<string, string>();

async function catalogId(slug: string, householdId: string | null = null): Promise<string> {
  const key = `${householdId ?? "g"}:${slug}`;
  const cached = ids.get(key);
  if (cached) return cached;
  const [row] = await db
    .select({ id: schema.catalogItem.id })
    .from(schema.catalogItem)
    .where(
      and(
        eq(schema.catalogItem.slug, slug),
        householdId ? eq(schema.catalogItem.householdId, householdId) : isNull(schema.catalogItem.householdId),
      ),
    );
  if (!row) throw new Error(`catalog item not found: ${slug}`);
  ids.set(key, row.id);
  return row.id;
}

beforeAll(async () => {
  ({ db, client } = await createImportTestDb());
  ctx = await makeHouseholdFixture(db);

  // Motorun önceden hesapladığı hedef (üstüne yazılmalı, hesaplanan değer korunmalı)
  await db.insert(schema.target).values({
    planId: ctx.planId,
    catalogItemId: await catalogId("icme-suyu"),
    quantity: 84,
    unit: "L",
    priority: "kritik",
    reason: "2 kişi × 3 L × 14 gün",
  });
  // Zaten stokta olan kalem: yeni lot açılmamalı
  await db.insert(schema.lot).values({
    householdId: ctx.householdId,
    catalogItemId: await catalogId("pil-aa"),
    quantity: 8,
    unit: "adet",
    dateType: "SKT",
    expiresOn: "2030-12-31",
    datePrecision: "year",
    createdBy: ctx.userId,
    updatedBy: ctx.userId,
  });

  parsed = await readWorkbook(readFileSync(FIXTURE));
  const catalog = await loadImportCatalog(db, ctx.householdId);
  plan = planImport({ listRows: parsed.listRows, orderRows: parsed.orderRows, catalog, ignoredRows: parsed.ignoredRows, warnings: parsed.warnings });
  report = await applyImport(db, { householdId: ctx.householdId, userId: ctx.userId, planId: ctx.planId, today: TODAY, defaultLocationId: ctx.locationId }, plan);
}, 60_000);

afterAll(async () => {
  await client?.close();
});

describe("applyImport", () => {
  it("rapor sayıları planla tutarlı", () => {
    expect(report).toMatchObject({
      added: plan.summary.created,
      matched: plan.summary.matched,
      skipped: plan.summary.skipped,
      itemsCreated: plan.summary.newItems,
      targetsSet: plan.summary.targets,
      lotsSkipped: 1,
      lotsCreated: plan.summary.lots - 1,
      ordersCreated: 5,
      ordersSkipped: 0,
      linesCreated: SAMPLE_ORDERS.length,
      ordersTotal: SAMPLE_ORDERS_TOTAL,
    });
    expect(report.added + report.matched + report.skipped).toBe(parsed.listRows.length);
    expect(report.messages.some((m) => m.level === "warning")).toBe(true);
    expect(report.messages.every((m) => m.text.length > 0)).toBe(true);
  });

  it("yeni hane kalemleri", async () => {
    const own = await db.select().from(schema.catalogItem).where(eq(schema.catalogItem.householdId, ctx.householdId));
    expect(own).toHaveLength(plan.summary.newItems);
    const cay = own.find((i) => i.slug === "h-cay-ve-kahve")!;
    expect(cay).toMatchObject({ name: "Çay ve kahve", category: "Gıda", unit: "paket", defaultPriority: "iyi", preferredSource: "Migros", dateTypeDefault: "TETT" });
    expect(own.every((i) => i.slug.startsWith("h-"))).toBe(true);
  });

  it("hedef üstüne yazımları: var olan hesaplanan hedef korunur", async () => {
    const targets = await db.select().from(schema.target).where(eq(schema.target.planId, ctx.planId));
    expect(targets.filter((t) => t.isOverride)).toHaveLength(plan.summary.targets);
    const waterId = await catalogId("icme-suyu");
    const water = targets.find((t) => t.catalogItemId === waterId)!;
    expect(water).toMatchObject({ quantity: 84, reason: "2 kişi × 3 L × 14 gün", isOverride: true, overrideQuantity: 114, overrideNote: "Tablo: 6 adet (≈114 L)" });
    const kuruId = await catalogId("kuru-gida");
    const kuru = targets.find((t) => t.catalogItemId === kuruId)!;
    expect(kuru).toMatchObject({
      quantity: 24500,
      unit: "kcal",
      priority: "onemli",
      overrideQuantity: 24500,
      overrideNote: "Tablo: Pirinç 2 kg + Bulgur 2 kg + Makarna 3 paket",
      reason: "Tablodan içe aktarıldı",
    });
    // Çanta planına dokunulmaz
    expect(await db.select().from(schema.target).where(eq(schema.target.planId, ctx.bagPlanId))).toHaveLength(0);
  });

  it("katalog tercihleri: yalnızca katalogdan farklı değerler", async () => {
    const [pref] = await db
      .select()
      .from(schema.catalogPref)
      .where(and(eq(schema.catalogPref.householdId, ctx.householdId), eq(schema.catalogPref.catalogItemId, await catalogId("icme-suyu"))));
    expect(pref).toMatchObject({
      preferredSource: "Su bayii", // katalog: Migros
      priority: null, // katalog da kritik
      checkIntervalDays: null, // katalog da 180
      storageHint: { summer: "merdiven altı", winter: "merdiven altı" },
      note: "Damacanalar güneş görmeyen yerde",
    });
  });

  it("lotlar ve kontrol görevleri", async () => {
    const lots = await db.select().from(schema.lot).where(eq(schema.lot.householdId, ctx.householdId));
    expect(lots).toHaveLength(plan.summary.lots - 1 + 1); // + önceden var olan pil lotu
    const waterId = await catalogId("icme-suyu");
    const water = lots.find((l) => l.catalogItemId === waterId)!;
    expect(water).toMatchObject({
      quantity: 114,
      unit: "L",
      dateType: "TETT",
      expiresOn: "2027-08-31",
      datePrecision: "month",
      status: "active",
      needsCheck: false,
      locationId: ctx.locationId,
      createdBy: ctx.userId,
      updatedBy: ctx.userId,
      note: "İçme suyu (damacana)",
    });
    expect(lots.filter((l) => l.needsCheck)).toHaveLength(plan.summary.placeholderLots);
    const pilId = await catalogId("pil-aa");
    expect(lots.filter((l) => l.catalogItemId === pilId)).toHaveLength(1);

    const checks = await db.select().from(schema.check).where(eq(schema.check.householdId, ctx.householdId));
    expect(checks).toHaveLength(report.checksCreated);
    expect(report.checksCreated).toBe(plan.summary.checks - 1); // pil-aa lotu atlandı
    const waterCheck = checks.find((c) => c.lotId === water.id)!;
    expect(waterCheck).toMatchObject({ kind: "kit_review", intervalDays: 180, nextDueOn: "2027-06-07", catalogItemId: water.catalogItemId });
    const pbId = await catalogId("powerbank");
    expect(checks.find((c) => c.catalogItemId === pbId)).toMatchObject({ kind: "recharge", intervalDays: 90, nextDueOn: "2027-03-09" });
    const coId = await catalogId("co-dedektoru");
    expect(checks.find((c) => c.catalogItemId === coId)).toMatchObject({ kind: "sensor_test", intervalDays: 30 });
  });

  it("siparişler ve satırlar", async () => {
    const orders = await db.select().from(schema.orders).where(eq(schema.orders.householdId, ctx.householdId));
    expect(orders.map((o) => [o.site, o.orderNo, o.status]).sort()).toEqual(
      [
        ["Bauhaus", "BH-559102", "placed"],
        ["Eczane", null, "delivered"],
        ["Hepsiburada", "HB-7741029", "cancelled"],
        ["Hepsiburada", "HB-7741029", "shipped"],
        ["Migros", "MS-2026-11-0042", "delivered"],
      ].sort(),
    );
    const lines = await db.select().from(schema.orderLine);
    expect(lines).toHaveLength(SAMPLE_ORDERS.length);
    const total = Math.round(lines.reduce((s, l) => s + (l.amount ?? 0), 0) * 100) / 100;
    expect(total).toBe(SAMPLE_ORDERS_TOTAL);
    expect(lines.every((l) => l.catalogItemId)).toBe(true);
    const erikli = lines.find((l) => l.title === "Erikli Su 5 L")!;
    expect(erikli).toMatchObject({ quantity: 6, amount: 89.7, eta: "2026-11-03", receivedOn: "2026-11-03", catalogItemId: await catalogId("icme-suyu") });
    const aaa = lines.find((l) => l.title === "Duracell AAA 12'li")!;
    expect(aaa).toMatchObject({ receivedOn: null, catalogItemId: await catalogId("pil-aaa") });
    const hb = orders.find((o) => o.orderNo === "HB-7741029" && o.status === "shipped")!;
    expect(hb).toMatchObject({ orderedOn: "2026-11-20", note: "İptal edilen satırlar ayrı kayıtta: Duracell AAA 12'li" });
    const hbCancelled = orders.find((o) => o.orderNo === "HB-7741029" && o.status === "cancelled")!;
    expect(lines.filter((l) => l.orderId === hbCancelled.id).map((l) => l.title)).toEqual(["Duracell AAA 12'li"]);
  });

  it("denetim kaydı", async () => {
    const logs = await db.select().from(schema.auditLog).where(eq(schema.auditLog.householdId, ctx.householdId));
    expect(logs.find((l) => l.entity === "import")).toMatchObject({ action: "import", userId: ctx.userId });
  });

  it("aynı dosya yeniden içe aktarılınca çoğaltma yapmaz", async () => {
    const catalog = await loadImportCatalog(db, ctx.householdId);
    const again = planImport({ listRows: parsed.listRows, orderRows: parsed.orderRows, catalog });
    expect(again.summary.created).toBe(0);
    expect(again.summary.matched).toBe(plan.summary.matched + plan.summary.created);
    const before = await db.select().from(schema.lot);
    const r2 = await applyImport(db, { householdId: ctx.householdId, userId: ctx.userId, planId: ctx.planId, today: TODAY }, again);
    expect(r2).toMatchObject({ itemsCreated: 0, lotsCreated: 0, checksCreated: 0, ordersCreated: 0, ordersSkipped: 5, linesCreated: 0 });
    expect(await db.select().from(schema.lot)).toHaveLength(before.length);
    expect(await db.select().from(schema.catalogItem).where(eq(schema.catalogItem.householdId, ctx.householdId))).toHaveLength(plan.summary.newItems);
  });

  it("geçersiz plan kimliğinde hiçbir şey yazılmaz", async () => {
    const lotsBefore = (await db.select().from(schema.lot)).length;
    await expect(
      applyImport(db, { householdId: ctx.householdId, userId: ctx.userId, planId: "00000000-0000-0000-0000-000000000000", today: TODAY }, plan),
    ).rejects.toThrow(/Plan bulunamadı/);
    expect((await db.select().from(schema.lot)).length).toBe(lotsBefore);
  });
});

describe("dışa aktarma ve gidiş-dönüş", () => {
  let data: ExportData;

  beforeAll(async () => {
    data = await collectExportData(db, ctx.householdId, TODAY, ctx.planId);
  });

  it("collectExportData", () => {
    expect(data).toMatchObject({ householdName: "Evimiz", planName: "Ev (14 gün)", planDays: 14, today: TODAY });
    const water = data.items.find((i) => i.slug === "icme-suyu")!;
    expect(water).toMatchObject({
      name: "İçme suyu",
      category: "Su",
      target: { quantity: 114, unit: "L", isOverride: true },
      source: "Su bayii",
      storageHint: { summer: "merdiven altı", winter: "merdiven altı" },
      priority: "kritik",
      inStock: true,
      earliestExpiry: { iso: "2027-08-31", precision: "month" },
      checkIntervalDays: 180,
    });
    // Liste: hedefi, stoğu ya da tercihi olan her kalem + hane kalemleri
    const slugs = new Set(data.items.map((i) => i.slug));
    for (const item of plan.items) expect(slugs.has(item.slug), item.slug).toBe(true);
    expect(data.lots).toHaveLength(plan.summary.lots);
    expect(data.lots.find((l) => l.itemName === "İçme suyu")).toMatchObject({ location: "Kiler", status: "active", dateType: "TETT" });
    expect(data.orders.flatMap((o) => o.lines)).toHaveLength(SAMPLE_ORDERS.length);
    // Kategori sırası: Su önce
    expect(data.items[0].category).toBe("Su");
  });

  it("xlsx: Liste satırları içe aktarmayla aynı düzende ve geri okunur", async () => {
    const buf = await buildExportWorkbook(data);
    expect(buf.subarray(0, 2).toString("latin1")).toBe("PK");
    const back = await readWorkbook(buf);
    expect(back.listSheet).toBe("Liste");
    expect(back.listHeaderRow).toBe(4);
    expect(back.ordersSheet).toBe("Siparişler");
    expect(back.listRows).toHaveLength(data.items.length);
    expect(back.ignoredRows.filter((r) => r.sheet === "Liste")).toEqual([]);

    const waterRow = back.listRows.find((r) => r.product === "İçme suyu")!;
    expect(waterRow).toMatchObject({
      category: "Su",
      quantity: "114 L",
      source: "Su bayii",
      storage: "Yaz: merdiven altı · Kış: merdiven altı",
      priority: "Kritik",
      done: true,
      skt: "Ağu 2027",
      check: "6 ayda bir",
    });

    // Gidiş-dönüş: aynı kalemlere eşleşir, sayılar tutar
    const catalog = await loadImportCatalog(db, ctx.householdId);
    const replan = planImport({ listRows: back.listRows, orderRows: back.orderRows, catalog });
    const bySlug = new Map(data.items.map((i) => [i.name, i.slug]));
    for (const r of replan.rows) {
      expect(r.action, r.name).toBe("match");
      expect(r.slug, r.name).toBe(bySlug.get(r.name));
    }
    for (const item of data.items) {
      const p = replan.items.find((i) => i.slug === item.slug)!;
      if (item.target) expect(p.target?.quantity, item.slug).toBe(item.target.quantity);
      expect(p.priority, item.slug).toBe(item.priority);
      expect(p.checkIntervalDays ?? null, item.slug).toBe(item.checkIntervalDays);
    }
    const waterPlan = replan.rows.find((r) => r.slug === "icme-suyu")!;
    expect(waterPlan.lot).toMatchObject({ expiresOn: "2027-08-31", precision: "month" });
    // Tarihler (gün/ay/yıl hassasiyetiyle) ve kontrol metinleri kayıpsız geri okunur
    for (const item of data.items) {
      const r = replan.rows.find((x) => x.slug === item.slug)!;
      expect(r.lot?.expiresOn ?? null, item.slug).toBe(item.earliestExpiry?.iso ?? null);
      if (item.earliestExpiry) expect(r.lot?.precision, item.slug).toBe(item.earliestExpiry.precision);
      expect(r.done, item.slug).toBe(item.inStock);
    }
    const noisy = replan.rows.flatMap((r) => r.warnings).filter((w) => /SKT okunamadı|Kontrol sıklığı|Öncelik anlaşılamadı/.test(w));
    expect(noisy).toEqual([]);
    expect(replan.summary.ordersTotal).toBe(SAMPLE_ORDERS_TOTAL);
    // Dışa aktarma siparişleri tarihe göre sıralar
    const shape = (p: ImportPlan) => p.orders.map((o) => `${o.site}|${o.orderNo}|${o.status}|${o.lines.length}|${o.total}`).sort();
    expect(shape(replan)).toEqual(shape(plan));
  });

  it("xlsx: Lotlar ve Siparişler sayfaları", async () => {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await buildExportWorkbook(data)) as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Liste", "Lotlar", "Siparişler"]);
    const lots = wb.getWorksheet("Lotlar")!;
    expect(lots.getRow(1).values).toEqual([undefined, "Kalem", "Ürün", "Miktar", "Birim", "Tarih türü", "Tarih", "Hassasiyet", "Konum", "Durum", "Not"]);
    expect(lots.rowCount).toBe(data.lots.length + 1);
    const orders = wb.getWorksheet("Siparişler")!;
    expect(orders.getRow(1).getCell(1).value).toBe("Ürün");
    expect(orders.rowCount).toBe(SAMPLE_ORDERS.length + 1);
  });

  it("csv: BOM, ';' ayırıcı, geri okunur", async () => {
    const csv = buildExportCsv(data);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.split("\r\n")[0]).toBe("﻿Kategori;Ürün;Miktar (14 gün);Nereden;Nerede saklanır;Öncelik;Tamam;SKT;Kalan gün;Kontrol;Not");
    const back = readCsv(csv);
    expect(back.listRows).toHaveLength(data.items.length);
    const catalog = await loadImportCatalog(db, ctx.householdId);
    const replan = planImport({ listRows: back.listRows, catalog });
    expect(replan.rows.every((r) => r.action === "match")).toBe(true);
    expect(replan.rows.find((r) => r.slug === "icme-suyu")).toMatchObject({ done: true, checkIntervalDays: 180, quantity: { target: { quantity: 114 } } });
  });
});
