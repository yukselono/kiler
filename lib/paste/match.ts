/**
 * Yapıştırılan satırların envanterle eşleştirilmesinde ortak tipler ve yapay zekâsız yedek eşleştirme (ad benzerliği).
 * Bir kayıt en çok bir satırla eşleşir: aynı üründen iki satır (iki ayrı tarih) varsa ikincisi yeni kayıt olur.
 */
import { convertUnit, isCountUnit, isMeasureUnit, normalizeUnit } from "@/lib/engine/units";
import { createMatcher, normalizeForMatch } from "@/lib/import/mapping";
import type { ReceiptCategory } from "@/lib/receipt/lines";
import { BUNDLE_RE, type PasteLine } from "./parse";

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
  /** Aynı ürünün aynı tarihli (ya da hepsi tarihsiz) ayrı kayıtlarında ortak; tek kayıtta boş */
  group?: string | null;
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
const FILLER = new Set(["buyuk", "kucuk", "orta", "boy", "paket", "paketi", "avantaj", "ambalajli", "kutu", "adet", "hazir"]);
const words = (s: string) =>
  normalizeForMatch(s.replace(BUNDLE_RE, " "))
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
  /** Miktar "paket × içindeki adet" olarak hesaplandı; ekranda gösterilir */
  packs?: { count: number; inner: number };
}

type Quantities = Pick<PasteLine, "quantity" | "unit" | "pack"> & Partial<Pick<PasteLine, "inner">>;
type LotQuantities = Pick<PasteLot, "quantity" | "unit" | "pack" | "countPack">;

/** Kayıttaki miktara oranca en yakın aday */
const closest = (now: number, options: number[]) => options.reduce((a, b) => (Math.abs(Math.log(b / now)) < Math.abs(Math.log(a / now)) ? b : a));

/**
 * "6'lı 4 adet": kayıt paketi mi (4) içindekileri mi (24) sayıyor? Nottaki boy kaydın paket boyuyla karşılaştırılır;
 * boy bilinmiyorsa kayıttaki miktara en yakın olan seçilir. Yanlış seçim stoğu birkaç kat değiştirir.
 */
function countsPieces(q: number, inner: number, line: Quantities, lot: LotQuantities): boolean {
  const lotSize = line.pack?.whole && lot.pack ? convertUnit(lot.pack.size, lot.pack.unit, line.pack.unit) : null;
  if (lotSize !== null && lotSize > 0) return closest(lotSize, [line.pack!.size, line.pack!.size / inner]) !== line.pack!.size;
  return lot.quantity > 0 && closest(lot.quantity, [q, q * inner]) !== q;
}

/** Satırın kayda yazacağı miktar. Kayıt ölçüyle tutuluyorsa (1000 g) paket sayısı paket boyutuyla çevrilir. */
export function quantityForLot(line: Quantities, lot: LotQuantities): ProposedQuantity {
  const same = { quantity: lot.quantity, unit: lot.unit, kept: false };
  const q = line.quantity;
  if (q === null) return same;
  if (isMeasureUnit(lot.unit)) {
    const pack = !line.unit || isCountUnit(line.unit) ? (line.pack ?? lot.pack) : { size: 1, unit: line.unit };
    const converted = pack ? convertUnit(q * pack.size, pack.unit, lot.unit) : null;
    if (converted === null) return { ...same, kept: true };
    // "200 ml 6'lı" ya da kaydın kendi paket boyu: boy tek birinin mi bütün paketin mi belli değil
    const unsure = line.inner && !line.pack?.whole && (!line.unit || isCountUnit(line.unit)) && lot.quantity > 0;
    const total = unsure ? closest(lot.quantity, [converted, converted * line.inner!]) : converted;
    return { quantity: round(total), unit: lot.unit, kept: false };
  }
  if (line.inner && (!line.unit || isCountUnit(line.unit)) && countsPieces(q, line.inner, line, lot)) {
    return { quantity: q * line.inner, unit: lot.unit, kept: false, packs: { count: q, inner: line.inner } };
  }
  // "6 adet" çoğu zaman "6 paket" demektir: kalemin kendisi adetle sayılmıyorsa (pil) kayıttaki birim kalır
  const lotUnit = normalizeUnit(lot.unit);
  const unit = !line.unit || (line.unit === "adet" && lotUnit !== "adet" && !lot.countPack) ? lot.unit : line.unit;
  return { quantity: q, unit, kept: false };
}

/** Notta tek satır olan ürünün stoktaki ayrı kayıtları */
export interface SplitLots {
  /** Eşleşen kayıt dışındakiler */
  others: string[];
  total: number;
  /** Nottaki miktar kayıtların toplamını tutuyor (ya da notta miktar yok): tarih hepsine yazılır */
  matches: boolean;
}

/**
 * Ürün stokta birkaç ayrı kayıttaysa nottaki "24 kutu" tek kayda yazılmaz (toplam şişerdi): miktarlara dokunulmaz, toplam
 * tutuyorsa tarih hepsine yazılır. `taken`: başka satırların güncellediği kayıtlar (aynı üründen iki satır).
 */
export function quantityForLots(line: Quantities, lot: PasteLot, lots: Iterable<PasteLot>, taken: ReadonlySet<string>): ProposedQuantity & { split?: SplitLots } {
  const group = lot.group ? [...lots].filter((l) => l.group === lot.group && l.id !== lot.id) : [];
  const others = group.filter((l) => !taken.has(l.id));
  if (!others.length) return quantityForLot(line, lot);
  const total = round(others.reduce((n, l) => n + l.quantity, lot.quantity));
  const q = quantityForLot(line, { ...lot, quantity: total });
  const matches = others.length === group.length && (line.quantity === null || (!q.kept && q.quantity === total));
  return { quantity: lot.quantity, unit: lot.unit, kept: false, split: { others: others.map((l) => l.id), total, matches } };
}

/** Yeni kaydın miktarı: paket boyutu yazıyorsa adet × boyut */
export function quantityForNew(line: Quantities): ProposedQuantity {
  const q = line.quantity ?? 1;
  if (line.pack) return { quantity: round(q * line.pack.size), unit: line.pack.unit, kept: false };
  // "3'lü 2 adet" iki pakettir
  const unit = line.inner && line.quantity !== null && line.unit === "adet" ? "paket" : (line.unit ?? "adet");
  return { quantity: q, unit, kept: false };
}
