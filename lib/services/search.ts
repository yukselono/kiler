/**
 * Genel arama (/ara): hanenin stoğu, katalog kalemleri, konumlar, alışveriş listesi, siparişler ve uygulama
 * sayfaları tek kutudan. Hane verisi küçüktür (yüzlerce satır); eşleştirme bellekte, Türkçe karakter ve büyük
 * küçük harf farkı gözetmeden yapılır ("şeker" ~ "SEKER"). Aranan her sözcük satırda geçmelidir.
 */
import { formatDateTr, normalizeTr } from "@/lib/dates";
import type { Db } from "@/lib/db/client";
import { TASK_CATEGORY } from "@/lib/catalog/buyable";
import { formatNumber, orderStatusLabel } from "@/lib/i18n/tr";
import { SEARCH_PAGES } from "@/lib/search/pages";
import { catalogOptions } from "./catalog-options";
import { listLocations, listLots } from "./inventory";
import { listItems } from "./list";
import { listOrders } from "./orders";

export const SEARCH_MIN_LENGTH = 2;
const PER_GROUP = 8;

export interface SearchHit {
  key: string;
  title: string;
  detail: string | null;
  href: string;
}

export type SearchGroupId = "stok" | "kalem" | "konum" | "liste" | "siparis" | "sayfa";

export interface SearchGroup {
  id: SearchGroupId;
  title: string;
  hits: SearchHit[];
  /** Gösterilmeyen eşleşme sayısı */
  more: number;
}

/** Aranan metin → sözcükler (Türkçe karakterler sadeleşir). Çok kısa sorgu boş döner. */
export function searchTerms(q: string): string[] {
  const t = q.trim();
  if (t.length < SEARCH_MIN_LENGTH) return [];
  return normalizeTr(t).split(/\s+/).filter(Boolean).slice(0, 8);
}

export function matchesTerms(terms: readonly string[], ...fields: (string | null | undefined)[]): boolean {
  const hay = normalizeTr(fields.filter(Boolean).join(" "));
  return terms.length > 0 && terms.every((t) => hay.includes(t));
}

function group(id: SearchGroupId, title: string, hits: SearchHit[]): SearchGroup {
  return { id, title, hits: hits.slice(0, PER_GROUP), more: Math.max(0, hits.length - PER_GROUP) };
}

export async function searchHousehold(db: Db, householdId: string, q: string, today: string): Promise<SearchGroup[]> {
  const terms = searchTerms(q);
  if (!terms.length) return [];
  const has = (...f: (string | null | undefined)[]) => matchesTerms(terms, ...f);

  const [lots, catalog, locations, list, orders] = await Promise.all([
    listLots(db, householdId, today),
    catalogOptions(db, householdId),
    listLocations(db, householdId),
    listItems(db, householdId),
    listOrders(db, householdId),
  ]);

  const stockedItems = new Set(lots.map((r) => r.item.id));
  const stock = lots
    .filter((r) => has(r.title, r.item.name, r.item.category, r.location?.name, r.lot.note))
    .map((r) => ({
      key: r.lot.id,
      title: r.title,
      detail: [
        `${formatNumber(r.lot.quantity, 2)} ${r.lot.unit}`,
        r.location?.name ?? "Konum yok",
        r.effectiveExpiry ? `son tarih ${formatDateTr(r.effectiveExpiry)}` : null,
      ]
        .filter(Boolean)
        .join(" · "),
      href: `/envanter/${r.lot.id}`,
    }));

  const items = catalog
    .filter((c) => c.category !== TASK_CATEGORY && has(c.name, c.category))
    .map((c) =>
      stockedItems.has(c.id)
        ? { key: c.id, title: c.name, detail: `${c.category} · stokta`, href: `/envanter?q=${encodeURIComponent(c.name)}` }
        : { key: c.id, title: c.name, detail: `${c.category} · stokta yok, eklemek için dokunun`, href: `/envanter/yeni?kalem=${c.id}` },
    );

  const places = locations
    .filter((l) => has(l.name))
    .map((l) => ({ key: l.id, title: l.name, detail: "Konumdaki ürünler (tur modu)", href: `/tur/${l.id}` }));

  const listHits = list
    .filter((r) => has(r.title, r.store, r.note))
    .map((r) => ({
      key: r.id,
      title: r.title,
      detail: [`${formatNumber(r.quantity, 2)} ${r.unit}`, r.store].filter(Boolean).join(" · "),
      href: "/liste",
    }));

  const orderHits = orders
    .filter((o) => has(o.order.site, o.order.orderNo, o.order.note, ...o.lines.map((l) => l.line.title)))
    .map((o) => ({
      key: o.order.id,
      title: o.order.site || "Sipariş",
      detail: [o.order.orderedOn ? formatDateTr(o.order.orderedOn) : null, orderStatusLabel[o.order.status], `${o.lines.length} kalem`]
        .filter(Boolean)
        .join(" · "),
      href: "/siparisler",
    }));

  const pages = SEARCH_PAGES.filter((p) => has(p.title, p.words)).map((p) => ({ key: p.href, title: p.title, detail: p.detail, href: p.href }));

  return [
    group("stok", "Stoktakiler", stock),
    group("kalem", "Kalemler", items),
    group("konum", "Konumlar", places),
    group("liste", "Alışveriş listesi", listHits),
    group("siparis", "Siparişler", orderHits),
    group("sayfa", "Sayfalar", pages),
  ].filter((g) => g.hits.length > 0);
}
