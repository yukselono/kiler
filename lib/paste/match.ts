/**
 * Yapıştırılan satırların envanterle eşleştirilmesinde ortak tipler ve yapay zekâsız yedek eşleştirme (ad benzerliği).
 * Bir kayıt en çok bir satırla eşleşir: aynı üründen iki satır (iki ayrı tarih) varsa ikincisi yeni kayıt olur.
 */
import { convertUnit, isCountUnit, isMeasureUnit, normalizeUnit } from "@/lib/engine/units";
import { createMatcher, normalizeForMatch } from "@/lib/import/mapping";
import type { ReceiptCategory } from "@/lib/receipt/lines";
import type { PasteLine } from "./parse";

/** Envanterdeki kaydın ekranda ve eşleştirmede kullanılan özeti */
export interface PasteLot {
  id: string;
  /** Ürün adı, yoksa katalog kalemi */
  title: string;
  catalogItemId: string;
  itemName: string;
  category: string;
  /** Fiş ya da faturadan eklendiyse belgedeki satır */
  receiptText: string | null;
  quantity: number;
  unit: string;
  expiresOn: string | null;
  datePrecision: "day" | "month" | "year" | null;
  location: string | null;
  /** Ürünün ya da belgedeki satırın paket boyutu */
  pack: { size: number; unit: string } | null;
  /** Katalog paketi sayımla mı (ör. 4'lü pil) */
  countPack: boolean;
}

export interface PasteCatalogItem {
  id: string;
  slug: string;
  name: string;
  category: string;
}

export interface PasteMatch {
  lotId: string | null;
  catalogItemId: string | null;
  /** Kalem eşleşmezse yeni kalemin kategorisi */
  category: ReceiptCategory;
}

/** "Fiş (Migros): BALDO PİRİNÇ 1KG" → "BALDO PİRİNÇ 1KG". Kullanıcının kendi notu alınmaz (modele gitmez). */
export function receiptTextOf(note: string | null): string | null {
  return note?.match(/^(?:Fiş|Fatura)(?: \([^)]*\))?: (.+)$/)?.[1].trim() || null;
}

export const lotLabel = (l: PasteLot) => (l.receiptText && normalizeForMatch(l.title) === normalizeForMatch(l.itemName) ? l.receiptText : l.title);

const LOT_THRESHOLD = 0.8;

/** Boy ve ambalaj sözcükleri ürünü ayırt etmez */
const FILLER = new Set(["buyuk", "kucuk", "orta", "boy", "paket", "kutu", "adet", "hazir"]);
const words = (s: string) =>
  normalizeForMatch(s)
    .split(" ")
    .filter((w) => w.length > 1 && !FILLER.has(w));

/**
 * Notta yazan her sözcük kaydın adında da geçmeli (ek farkı olabilir: "mercimek" ~ "mercimekli"). Yalnızca harf
 * benzerliği yetmez: "Fıstık ezmesi" ile "Fındık ezmesi" farklı üründür, yanlış kaydın tarihi ezilmemeli.
 */
function allWordsIn(line: string, record: string): boolean {
  const have = words(record);
  const want = words(line);
  return want.length > 0 && want.every((w) => have.some((h) => h === w || (Math.min(h.length, w.length) >= 4 && (h.startsWith(w) || w.startsWith(h)))));
}

export function matchByName(lines: readonly PasteLine[], lots: readonly PasteLot[], catalog: readonly PasteCatalogItem[]): PasteMatch[] {
  const items = createMatcher([...catalog]);
  const out = lines.map((l): PasteMatch => {
    const m = items.match(l.name).match;
    return { lotId: null, catalogItemId: m?.item.id ?? null, category: (m?.item.category as ReceiptCategory) ?? "Gıda" };
  });

  // Adı belli kayıtlar: en iyi puandan başlayarak birebir
  const named = lots.flatMap((l) => [l.title, l.receiptText].filter((n): n is string => !!n && normalizeForMatch(n) !== normalizeForMatch(l.itemName)).map((name) => ({ slug: l.id, name, category: l.category })));
  // Haneye özel kalem gibi tek anlamlı adlar da tam eşleşmede sayılır
  for (const l of lots) named.push({ slug: l.id, name: l.itemName.replace(/\([^)]*\)/g, " "), category: l.category });
  const lotMatcher = createMatcher(named, { aliases: {} });
  const pairs = lines.flatMap((line, i) => named.filter((n) => allWordsIn(line.name, n.name)).map((n) => ({ i, lotId: n.slug, score: lotMatcher.score(words(line.name).join(" "), n) }))).filter((p) => p.score >= LOT_THRESHOLD);
  pairs.sort((a, b) => b.score - a.score || a.i - b.i);
  const used = new Set<string>();
  const assign = (i: number, lot: PasteLot) => {
    used.add(lot.id);
    out[i] = { lotId: lot.id, catalogItemId: lot.catalogItemId, category: lot.category as ReceiptCategory };
  };
  const byId = new Map(lots.map((l) => [l.id, l]));
  for (const p of pairs) if (!out[p.i].lotId && !used.has(p.lotId)) assign(p.i, byId.get(p.lotId)!);

  // Kalemin adı belirsiz tek kaydı: yalnızca o kaleme düşen tek satır varsa ("Kuru gıda" kaydı ↔ pirinç, bulgur… ayırt edilemez)
  out.forEach((m, i) => {
    if (m.lotId || !m.catalogItemId) return;
    if (out.filter((o) => o.catalogItemId === m.catalogItemId).length !== 1) return;
    const same = lots.filter((l) => l.catalogItemId === m.catalogItemId);
    if (same.length === 1 && !used.has(same[0].id) && !same[0].receiptText && same[0].title === same[0].itemName) assign(i, same[0]);
  });
  return out;
}

const round = (n: number) => Math.round(n * 1000) / 1000;

export interface ProposedQuantity {
  quantity: number;
  unit: string;
  /** Nottaki paket sayısı kaydın ölçüsüne (g, L…) çevrilemedi: kayıttaki miktar kalır */
  kept: boolean;
}

/** Satırın kayda yazacağı miktar. Kayıt ölçüyle tutuluyorsa (1000 g) paket sayısı paket boyutuyla çevrilir. */
export function quantityForLot(line: Pick<PasteLine, "quantity" | "unit" | "pack">, lot: Pick<PasteLot, "quantity" | "unit" | "pack" | "countPack">): ProposedQuantity {
  const same = { quantity: lot.quantity, unit: lot.unit, kept: false };
  const q = line.quantity;
  if (q === null) return same;
  if (isMeasureUnit(lot.unit)) {
    const pack = !line.unit || isCountUnit(line.unit) ? (line.pack ?? lot.pack) : { size: 1, unit: line.unit };
    const converted = pack ? convertUnit(q * pack.size, pack.unit, lot.unit) : null;
    return converted === null ? { ...same, kept: true } : { quantity: round(converted), unit: lot.unit, kept: false };
  }
  // "6 adet" çoğu zaman "6 paket" demektir: kalemin kendisi adetle sayılmıyorsa (pil) kayıttaki birim kalır
  const lotUnit = normalizeUnit(lot.unit);
  const unit = !line.unit || (line.unit === "adet" && lotUnit !== "adet" && !lot.countPack) ? lot.unit : line.unit;
  return { quantity: q, unit, kept: false };
}

/** Yeni kaydın miktarı: paket boyutu yazıyorsa adet × boyut */
export function quantityForNew(line: Pick<PasteLine, "quantity" | "unit" | "pack">): ProposedQuantity {
  const q = line.quantity ?? 1;
  if (line.pack) return { quantity: round(q * line.pack.size), unit: line.pack.unit, kept: false };
  return { quantity: q, unit: line.unit ?? "adet", kept: false };
}
