/**
 * İçe aktarma planı (kuru çalıştırma): önizleme ve eşleme ekranı için saf fonksiyon (SPEC §5.11).
 *
 * Her Liste satırı için: eşleşme ("match", puanıyla) | yeni kalem ("create") | atla ("skip", nedeniyle);
 * hedef üstüne yazımı ya da not, öncelik, mağaza, saklama ipucu, kontrol sıklığı, lot önerisi, uyarılar.
 * Aynı katalog kalemine düşen satırlar `items` içinde birleştirilir (ör. pirinç + bulgur + makarna →
 * "Pişirme gerektiren kuru gıda"); her satır yine kendi lotunu alır.
 *
 * Siparişler (site, sipariş no) ile gruplanır; sipariş no yoksa (site, sipariş tarihi) ile.
 */
import { normalizeTr } from "@/lib/dates";
import type { Priority } from "@/lib/engine/types";
import { priorityLabel } from "@/lib/i18n/tr";
import {
  CROSS_CATEGORY_THRESHOLD,
  canonicalCategory,
  cellText,
  classifyCheckInterval,
  createMatcher,
  householdSlug,
  isFoodItem,
  lotDateType,
  mapOrderStatus,
  normalizeForMatch,
  normalizeStore,
  packOf,
  parseDateCellDetailed,
  parseDone,
  parseMoney,
  parsePriority,
  parseStorageHint,
} from "./mapping";
import { formatQuantityText, guessUnit, parseCount, parseQuantity, pickForUnit } from "./parseQuantity";
import { planSheetLots, sheetLotHasCheck } from "./plan-lots";
import type {
  CatalogEntry,
  CheckKind,
  IgnoredRow,
  ImportOptions,
  ImportPlan,
  ImportSummary,
  LotProposal,
  OrderStatus,
  PlannedItem,
  PlannedOrder,
  PlannedOrderLine,
  PlannedRow,
  QuantityPlan,
  RawListRow,
  RawLotRow,
  RawOrderRow,
  StorageHint,
} from "./types";

/** İçe aktarılan hedeflerin gerekçe metni */
export const IMPORT_TARGET_REASON = "Tablodan içe aktarıldı";
/** Kategori yoksa yeni kalemin kategorisi */
export const FALLBACK_CATEGORY = "Diğer";

export interface PlanImportInput {
  listRows: RawListRow[];
  orderRows?: RawOrderRow[];
  /** "Lotlar" sayfası (dışa aktarılan dosyayı geri yükleme) */
  lotRows?: RawLotRow[];
  /** Genel katalog + hanenin kendi kalemleri */
  catalog: CatalogEntry[];
  options?: ImportOptions;
  /** Okuyucunun atladığı satırlar (önizlemede gösterilir) */
  ignoredRows?: IgnoredRow[];
  /** Okuyucu uyarıları */
  warnings?: string[];
}

interface ItemAccumulator {
  item: PlannedItem;
  entry: CatalogEntry | null;
  hasDate: boolean;
  priorities: Priority[];
  sources: string[];
  hints: StorageHint[];
  intervals: number[];
  notes: { rowName: string; text: string }[];
  quantities: { rowName: string; raw: string | null; target: QuantityPlan["target"]; note: string | null }[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Birden çok satır aynı kaleme düştüğünde en yüksek öncelik kullanılır ("Doktora sor" en sonda). */
const PRIORITY_RANK: Record<Priority, number> = { kritik: 0, onemli: 1, iyi: 2, doktora: 3 };

function sameName(a: string, b: string): boolean {
  return normalizeForMatch(a) === normalizeForMatch(b);
}

function qtyRawText(v: string | number | null): string | null {
  if (v == null) return null;
  if (typeof v === "number") return formatQuantityText(v, null);
  const s = v.trim();
  return s || null;
}

function aggregateStatus(statuses: OrderStatus[]): OrderStatus {
  const active = statuses.filter((s) => s !== "cancelled");
  if (!active.length) return "cancelled";
  if (active.every((s) => s === "delivered")) return "delivered";
  if (active.some((s) => s === "shipped" || s === "delivered")) return "shipped";
  return "placed";
}

/**
 * Kuru çalıştırma: veritabanına dokunmaz, aynı girdi için aynı planı üretir.
 */
export function planImport(input: PlanImportInput): ImportPlan {
  const { listRows, catalog } = input;
  const orderRows = input.orderRows ?? [];
  const options = {
    foodDateType: input.options?.foodDateType ?? "TETT",
    otherDateType: input.options?.otherDateType ?? "SKT",
  } as const;
  const overrides = input.options?.overrides ?? {};
  const matcher = createMatcher(catalog);

  // Elle seçimde slug → kalem (hane kalemi aynı slug'lı genel kalemin önüne geçer)
  const bySlug = new Map<string, CatalogEntry>();
  for (const c of catalog) if (!c.householdId) bySlug.set(c.slug, c);
  for (const c of catalog) if (c.householdId) bySlug.set(c.slug, c);

  const accs = new Map<string, ItemAccumulator>();
  const rows: PlannedRow[] = [];

  for (const raw of listRows) {
    const warnings: string[] = [];
    const name = raw.product?.replace(/\s+/g, " ").trim() ?? "";
    const categoryText = raw.category?.trim() || null;
    const category = canonicalCategory(categoryText) ?? categoryText;
    const rawQty = qtyRawText(raw.quantity);
    const row: PlannedRow = {
      rowNumber: raw.rowNumber,
      name,
      category,
      action: "skip",
      itemKey: null,
      slug: null,
      candidates: [],
      quantity: { raw: rawQty, parsed: null, target: null, note: null },
      priority: null,
      preferredSource: null,
      storageHint: null,
      checkIntervalDays: null,
      note: null,
      done: parseDone(raw.done),
      lot: null,
      warnings,
    };
    rows.push(row);

    if (!name) {
      row.reason = "Ürün adı boş";
      continue;
    }
    const ov = overrides[raw.rowNumber];
    if (ov?.action === "skip") {
      row.reason = "Önizlemede atlandı";
      continue;
    }

    /* ---- Kalem: eşleşme ya da yeni ---- */
    const result = matcher.match(name, category);
    row.candidates = result.candidates.map((c) => ({ slug: c.slug, name: c.name, category: c.category, score: c.score }));
    let entry: CatalogEntry | null = null;
    if (ov?.catalogSlug) {
      entry = bySlug.get(ov.catalogSlug) ?? null;
      if (entry) row.match = { slug: entry.slug, name: entry.name, score: 1, manual: true };
      else warnings.push(`Seçilen kalem katalogda yok (${ov.catalogSlug}); otomatik eşleşme kullanıldı.`);
    }
    if (!entry && ov?.action !== "create" && result.match) {
      entry = result.match.item;
      row.match = { slug: entry.slug, name: entry.name, score: result.match.score, manual: false };
    }
    if (categoryText && !canonicalCategory(categoryText)) warnings.push(`Kategori tanınmadı: "${categoryText}".`);

    const parsedQty = parseQuantity(raw.quantity);
    let acc: ItemAccumulator;
    if (entry) {
      row.action = "match";
      const scope = entry.householdId ? "household" : "global";
      const key = `cat:${scope === "household" ? "h" : "g"}:${entry.slug}`;
      acc =
        accs.get(key) ??
        newAccumulator({
          key,
          kind: "existing",
          scope,
          slug: entry.slug,
          name: entry.name,
          category: entry.category,
          unit: entry.unit,
          defaultPriority: entry.defaultPriority,
          dateTypeDefault: entry.dateTypeDefault ?? "none",
          checkKind: entry.checkKind ?? null,
          entry,
        });
      if (!row.match?.manual && result.match && !result.match.sameCategory && category) {
        warnings.push(`"${entry.category}" kategorisindeki kaleme eşlendi.`);
      }
    } else {
      row.action = "create";
      const slug = householdSlug(name);
      const key = `new:${slug}`;
      const newCategory = category ?? FALLBACK_CATEGORY;
      if (!category) warnings.push(`Kategori yok; "${FALLBACK_CATEGORY}" olarak eklenecek.`);
      acc =
        accs.get(key) ??
        newAccumulator({
          key,
          kind: "new",
          scope: "household",
          slug,
          name,
          category: newCategory,
          unit: guessUnit(parsedQty),
          defaultPriority: "onemli",
          dateTypeDefault: isFoodItem({ category: newCategory, name }) ? options.foodDateType : "none",
          checkKind: null,
          entry: null,
        });
      if (result.best && result.best.score >= 0.5 && ov?.action !== "create") {
        warnings.push(`Katalogda eşleşme bulunamadı (en yakın: ${result.best.name}, %${Math.round(result.best.score * 100)}); yeni kalem olacak.`);
      }
    }
    accs.set(acc.item.key, acc);
    const item = acc.item;
    row.itemKey = item.key;
    row.slug = item.slug;

    /* ---- Miktar → hedef ---- */
    if (parsedQty) {
      row.quantity.parsed = { value: parsedQty.value, unit: parsedQty.unit };
      const picked = pickForUnit(parsedQty, item.unit, acc.entry ? packOf(acc.entry) : null);
      if (picked) {
        row.quantity.target = { quantity: picked.value, unit: item.unit, estimated: picked.estimated };
        if (picked.estimated) {
          warnings.push(`Miktar yaklaşık ${formatQuantityText(picked.value, item.unit)} olarak hesaplandı ("${rawQty}").`);
        }
      } else {
        row.quantity.note = rawQty;
        warnings.push(`Miktar kalemin birimine (${item.unit}) çevrilemedi; not olarak saklanacak: "${rawQty}".`);
      }
    } else if (rawQty) {
      row.quantity.note = rawQty;
      warnings.push(`Miktar okunamadı; not olarak saklanacak: "${rawQty}".`);
    }

    /* ---- Diğer alanlar ---- */
    row.priority = parsePriority(raw.priority);
    if (raw.priority && !row.priority) warnings.push(`Öncelik anlaşılamadı: "${raw.priority}".`);
    row.preferredSource = normalizeStore(raw.source);
    row.storageHint = parseStorageHint(raw.storage);
    const extraNotes: string[] = [];
    const interval = classifyCheckInterval(raw.check);
    row.checkIntervalDays = interval.days;
    if (!interval.recognized) {
      warnings.push(`Kontrol sıklığı anlaşılamadı: "${raw.check}"; not olarak saklanacak.`);
      extraNotes.push(`Kontrol: ${raw.check}`);
    }
    const skt = parseDateCellDetailed(raw.skt, raw.sktFormat);
    if (skt.status === "invalid") {
      const t = cellText(raw.skt);
      warnings.push(`SKT okunamadı: "${t}"; not olarak saklanacak.`);
      extraNotes.push(`SKT (tablo): ${t}`);
    }
    const noteParts = [raw.note?.trim() || null, ...extraNotes].filter((x): x is string => Boolean(x));
    row.note = noteParts.length ? noteParts.join(" · ") : null;

    /* ---- Lot önerisi ---- */
    const date = skt.date;
    if (row.done || date) {
      const target = row.quantity.target;
      const known = row.done && target !== null && target.quantity > 0;
      const itemLike = { category: item.category, name: item.name, dateTypeDefault: item.dateTypeDefault };
      const lotNotes: string[] = [];
      if (!sameName(name, item.name)) lotNotes.push(name);
      if (known && target?.estimated) lotNotes.push(`Tablodaki miktar: ${rawQty}`);
      if (!known) {
        lotNotes.push(row.done ? "Tablodan yer tutucu: miktarı kontrol edin" : "Tamam işaretsiz: miktarı kontrol edin");
        if (row.done && rawQty) lotNotes.push(`Tablodaki miktar: ${rawQty}`);
      }
      const lot: LotProposal = {
        quantity: known && target ? target.quantity : 1,
        unit: item.unit,
        expiresOn: date?.iso ?? null,
        precision: date?.precision ?? null,
        dateType: lotDateType(itemLike, Boolean(date), options),
        placeholder: !known,
        needsCheck: !known,
        note: lotNotes.length ? lotNotes.join(" · ") : null,
      };
      row.lot = lot;
      if (!known) warnings.push(row.done ? "Tamam işaretli ama miktar bilinmiyor: yer tutucu lot (kontrol et)." : "SKT var ama Tamam işaretsiz: miktarı kontrol edilecek lot.");
    }

    /* ---- Birleştirme ---- */
    item.rows.push(raw.rowNumber);
    if (date) acc.hasDate = true;
    if (row.priority) acc.priorities.push(row.priority);
    if (row.preferredSource) acc.sources.push(row.preferredSource);
    if (row.storageHint) acc.hints.push(row.storageHint);
    if (row.checkIntervalDays != null) acc.intervals.push(row.checkIntervalDays);
    if (row.note) acc.notes.push({ rowName: name, text: row.note });
    if (row.quantity.raw || row.quantity.target) {
      acc.quantities.push({ rowName: name, raw: row.quantity.raw, target: row.quantity.target, note: row.quantity.note });
    }
  }

  /* ---- Kalemleri tamamla ---- */
  const items: PlannedItem[] = [];
  for (const acc of accs.values()) {
    const item = acc.item;
    const multi = item.rows.length > 1;
    item.priority = acc.priorities.length
      ? acc.priorities.reduce((best, p) => (PRIORITY_RANK[p] < PRIORITY_RANK[best] ? p : best))
      : null;
    item.preferredSource = acc.sources[0] ?? null;
    item.storageHint = acc.hints[0] ?? null;
    item.checkIntervalDays = acc.intervals.length ? Math.min(...acc.intervals) : null;
    if (item.priority && new Set(acc.priorities).size > 1) {
      item.warnings.push(`Satırlarda farklı öncelikler var; en yükseği (${priorityLabel[item.priority]}) kullanıldı.`);
    }
    if (new Set(acc.sources).size > 1) item.warnings.push(`Satırlarda farklı mağazalar var; ilki (${item.preferredSource}) kullanıldı.`);
    if (acc.intervals.length > 1 && new Set(acc.intervals).size > 1) {
      item.warnings.push(`Satırlarda farklı kontrol sıklıkları var; en sık olanı (${item.checkIntervalDays} gün) kullanıldı.`);
    }

    // Birden çok satır birleştiyse not hangi satırdan geldiğini söyler: "Pirinç: Hava almayan kapta"
    const notes = [
      ...new Set(acc.notes.map((n) => (multi && !sameName(n.rowName, item.name) ? `${n.rowName}: ${n.text}` : n.text))),
    ];
    const convertible = acc.quantities.filter((q) => q.target);
    const unconvertible = acc.quantities.filter((q) => !q.target && q.note);
    if (convertible.length && !unconvertible.length) {
      const sum = convertible.reduce((s, q) => s + (q.target?.quantity ?? 0), 0);
      const quantity = item.unit === "kcal" ? Math.round(sum) : round2(sum);
      let note: string | null = null;
      if (multi && convertible.length > 1) note = `Tablo: ${convertible.map((q) => `${q.rowName} ${q.raw ?? ""}`.trim()).join(" + ")}`;
      else {
        const q = convertible[0];
        if (q.raw && q.raw !== formatQuantityText(quantity, item.unit)) note = `Tablo: ${q.raw}`;
      }
      item.target = { quantity, unit: item.unit, note };
    } else {
      item.target = null;
      if (convertible.length && unconvertible.length) {
        item.warnings.push("Bazı satırların miktarı birime çevrilemedi; hedef yazılmayacak, miktarlar nota eklenecek.");
        for (const q of convertible) notes.push(`Miktar (${q.rowName}): ${q.raw}`);
      }
      for (const q of unconvertible) notes.push(multi ? `Miktar (${q.rowName}): ${q.note}` : `Miktar (tablo): ${q.note}`);
    }
    item.note = notes.length ? notes.join(" · ") : null;

    if (item.kind === "new") {
      item.defaultPriority = item.priority ?? "onemli";
      if (item.dateTypeDefault === "none" && acc.hasDate) item.dateTypeDefault = options.otherDateType;
      if (item.checkIntervalDays != null) item.checkKind = "kit_review";
    }
    items.push(item);
  }

  /* ---- Lotlar sayfası ---- */
  const lots = planSheetLots({ lotRows: input.lotRows ?? [], rows, items, catalog, options });

  /* ---- Siparişler ---- */
  // Önce Liste satırları (aynı dosyadaki ad), sonra katalog
  interface ListRef {
    slug: string;
    name: string;
    category: string;
    itemKey: string;
  }
  const listRefs: ListRef[] = [];
  const listIndex = new Map<string, ListRef>();
  for (const r of rows) {
    if (!r.itemKey || !r.slug) continue;
    const ref: ListRef = { slug: r.slug, name: r.name, category: r.category ?? "", itemKey: r.itemKey };
    listRefs.push(ref);
    const k = normalizeForMatch(r.name);
    if (!listIndex.has(k)) listIndex.set(k, ref);
  }
  const listMatcher = createMatcher(listRefs, { aliases: {} });
  const itemKeys = new Set(items.map((i) => i.key));
  const keyForSlug = (slug: string, householdId: string | null | undefined) => {
    const key = `cat:${householdId ? "h" : "g"}:${slug}`;
    return itemKeys.has(key) ? key : null;
  };
  type LineRef = Pick<PlannedOrderLine, "catalogSlug" | "itemKey" | "matchedVia">;
  const fromList = (text: string, minScore: number): ListRef | null => {
    const exact = listIndex.get(normalizeForMatch(text));
    if (exact) return exact;
    const m = listMatcher.match(text, null);
    return m.match && m.match.score >= minScore ? m.match.item : null;
  };
  const fromCatalog = (text: string, minScore: number): LineRef | null => {
    const m = matcher.match(text, null);
    if (!m.match || m.match.score < minScore) return null;
    return { catalogSlug: m.match.slug, itemKey: keyForSlug(m.match.slug, m.match.item.householdId), matchedVia: "catalog" };
  };
  const resolveLine = (listItem: string | null, title: string, warnings: string[]): LineRef => {
    if (listItem) {
      const hit = fromList(listItem, 0);
      if (hit) return { catalogSlug: hit.slug, itemKey: hit.itemKey, matchedVia: "list" };
      const cat = fromCatalog(listItem, 0);
      if (cat) return cat;
      warnings.push(`"Listedeki kalem" bulunamadı: "${listItem}"; ürün adıyla eşleme denendi.`);
    }
    const hit = fromList(title, CROSS_CATEGORY_THRESHOLD);
    if (hit) return { catalogSlug: hit.slug, itemKey: hit.itemKey, matchedVia: "title" };
    const cat = fromCatalog(title, CROSS_CATEGORY_THRESHOLD);
    if (cat) return { ...cat, matchedVia: "title" };
    return { catalogSlug: null, itemKey: null, matchedVia: null };
  };

  const orderMap = new Map<string, PlannedOrder & { statuses: OrderStatus[] }>();
  for (const r of orderRows) {
    const warnings: string[] = [];
    const title = r.title?.trim() || r.listItem?.trim() || "Adsız ürün";
    if (!r.title) warnings.push("Ürün adı boş.");
    const qtyText = cellText(r.quantity);
    let quantity = typeof r.quantity === "number" ? r.quantity : parseCount(qtyText);
    if (quantity == null || !(quantity > 0)) {
      if (qtyText) warnings.push(`Adet okunamadı: "${qtyText}"; 1 sayıldı.`);
      quantity = 1;
    }
    const amount = parseMoney(r.amount);
    if (amount == null && cellText(r.amount)) warnings.push(`Tutar okunamadı: "${cellText(r.amount)}".`);
    const eta = parseDateCellDetailed(r.eta);
    if (eta.status === "invalid") warnings.push(`Teslim tarihi okunamadı: "${cellText(r.eta)}".`);
    const orderedOn = parseDateCellDetailed(r.orderedOn);
    if (orderedOn.status === "invalid") warnings.push(`Sipariş tarihi okunamadı: "${cellText(r.orderedOn)}".`);
    let status = mapOrderStatus(r.status);
    if (!status) {
      if (r.status) warnings.push(`Durum anlaşılamadı: "${r.status}"; "Verildi" sayıldı.`);
      status = "placed";
    }
    const site = normalizeStore(r.site) ?? "";
    const orderNo = r.orderNo?.trim() || null;
    const orderedIso = orderedOn.date?.iso ?? null;
    const key = orderNo
      ? `no:${normalizeForMatch(site)}|${normalizeTr(orderNo)}`
      : `date:${normalizeForMatch(site)}|${orderedIso ?? ""}`;
    let order = orderMap.get(key);
    if (!order) {
      order = { key, site, orderNo, orderedOn: orderedIso, status, note: null, total: 0, lines: [], statuses: [] };
      orderMap.set(key, order);
    } else if (orderedIso && (!order.orderedOn || orderedIso < order.orderedOn)) {
      order.orderedOn = orderedIso;
    }
    const etaIso = eta.date?.iso ?? null;
    order.lines.push({
      rowNumber: r.rowNumber,
      title,
      quantity,
      amount,
      eta: etaIso,
      receivedOn: status === "delivered" ? etaIso : null,
      status,
      ...resolveLine(r.listItem?.trim() || null, title, warnings),
      warnings,
    });
    order.statuses.push(status);
  }
  const orders: PlannedOrder[] = [];
  const withTotal = (order: PlannedOrder): PlannedOrder => ({
    ...order,
    total: round2(order.lines.reduce((s, l) => s + (l.amount ?? 0), 0)),
  });
  for (const o of orderMap.values()) {
    const { statuses, ...order } = o;
    const cancelled = order.lines.filter((l) => l.status === "cancelled");
    const active = order.lines.filter((l) => l.status !== "cancelled");
    if (cancelled.length && active.length) {
      // Sipariş satırında durum alanı yok: iptal edilen satırlar aynı site/no ile ayrı bir "İptal" siparişi olur,
      // böylece teslim günü uyarısı ve harcama toplamı etkin siparişe karışmaz.
      const ref = order.orderNo ?? order.orderedOn ?? "";
      orders.push(
        withTotal({
          ...order,
          status: aggregateStatus(active.map((l) => l.status)),
          note: `İptal edilen satırlar ayrı kayıtta: ${cancelled.map((l) => l.title).join(", ")}`,
          lines: active,
        }),
      );
      orders.push(
        withTotal({
          ...order,
          key: `${order.key}|iptal`,
          status: "cancelled",
          note: `${order.site || "Sipariş"} ${ref} siparişinin iptal edilen satırları`.replace(/\s+/g, " ").trim(),
          lines: cancelled,
        }),
      );
      continue;
    }
    orders.push(withTotal({ ...order, status: aggregateStatus(statuses) }));
  }

  /* ---- Özet ---- */
  const ignored = input.ignoredRows ?? [];
  const warnings = [...(input.warnings ?? [])];
  const summary: ImportSummary = {
    listRows: rows.length,
    matched: rows.filter((r) => r.action === "match").length,
    created: rows.filter((r) => r.action === "create").length,
    skipped: rows.filter((r) => r.action === "skip").length,
    newItems: items.filter((i) => i.kind === "new").length,
    targets: items.filter((i) => i.target).length,
    lots: rows.filter((r) => r.lot).length + lots.filter((l) => l.action === "create").length,
    sheetLots: lots.filter((l) => l.action === "create").length,
    placeholderLots: rows.filter((r) => r.lot?.placeholder).length,
    checks:
      rows.filter((r) => r.lot && r.checkIntervalDays != null).length + lots.filter((l) => sheetLotHasCheck(l, items, catalog)).length,
    orders: orders.length,
    lines: orders.reduce((s, o) => s + o.lines.length, 0),
    ordersTotal: round2(orders.reduce((s, o) => s + o.total, 0)),
    ignoredRows: ignored.length,
    warnings:
      warnings.length +
      rows.reduce((s, r) => s + r.warnings.length, 0) +
      items.reduce((s, i) => s + i.warnings.length, 0) +
      lots.reduce((s, l) => s + l.warnings.length, 0) +
      orders.reduce((s, o) => s + o.lines.reduce((t, l) => t + l.warnings.length, 0), 0),
  };

  return { version: 1, options, rows, items, orders, lots, ignored, warnings, summary };
}

function newAccumulator(init: {
  key: string;
  kind: "existing" | "new";
  scope: "global" | "household";
  slug: string;
  name: string;
  category: string;
  unit: string;
  defaultPriority: Priority;
  dateTypeDefault: "STT" | "TETT" | "SKT" | "none";
  checkKind: CheckKind | null;
  entry: CatalogEntry | null;
}): ItemAccumulator {
  const { entry, ...rest } = init;
  return {
    item: {
      ...rest,
      rows: [],
      priority: null,
      preferredSource: null,
      storageHint: null,
      checkIntervalDays: null,
      note: null,
      target: null,
      warnings: [],
    },
    entry,
    hasDate: false,
    priorities: [],
    sources: [],
    hints: [],
    intervals: [],
    notes: [],
    quantities: [],
  };
}
