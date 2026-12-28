/**
 * Bilgisi eksik kayıtların internetten tamamlanması (SPEC §5.24): hangi kayıt eksik, hangi adla ve hangi markette aranır,
 * bulunan ürün kayda nasıl yazılır. Saf; aramayı lib/ai/lookup.ts yapar, kaydı lib/services/fill.ts yazar.
 */
import { TASK_CATEGORY } from "@/lib/catalog/buyable";
import { isCountUnit } from "@/lib/engine/units";
import { productTitle } from "@/lib/inventory/title";
import { receiptTextOf } from "@/lib/paste/match";
import { packFromText } from "@/lib/paste/parse";
import { fillFromLink, type LinkFill } from "@/lib/product-link";
import { detectMarket, fitsPrintedSize, type LookupCandidate, type LookupQuestion, type MarketId } from "@/lib/receipt/lookup";
import type { ReceiptCategory, ReceiptLine } from "@/lib/receipt/lines";
import { isFoodRecord, piecesFromText } from "./food-pack";

interface FillSource {
  lot: { id: string; version: number; quantity: number; unit: string; price: number | null; note: string | null };
  item: { name: string; category: string; unit: string; ruleKey: string | null; householdId: string | null };
  product: { name: string; brand: string | null; packSize: number | null; packUnit: string | null; kcalPerPack: number | null; url: string | null } | null;
}

/** Ürünü bilinmeyen ya da (gıdada) kalorisi tahminle sayılan kayıt; kendi sayfasından okunmuş ürün tamamdır. */
export function isIncomplete({ lot, item, product: p }: FillSource): boolean {
  return item.category !== TASK_CATEGORY && (!p || (isFoodRecord(item, lot.unit) && !p.kcalPerPack && !p.url));
}

export interface FillRow {
  id: string;
  version: number;
  /** Ekranda görünen ad: aranan yazı */
  label: string;
  quantity: number;
  unit: string;
  category: ReceiptCategory;
  market: MarketId;
  store: string | null;
  question: LookupQuestion;
}

const NOTE_STORE = /^(?:Fiş|Fatura) \(([^)]*)\):/;

/**
 * Eksik kayıt → arama satırı. Belgedeki yazı, ürünün adı ya da hanenin kendi kaleminin adı aranır; genel kalemde
 * ("Kuru gıda") aranacak bir ad yoktur: null. Kullanıcının kendi notu dışarı gönderilmez.
 */
export function fillRow(src: FillSource): FillRow | null {
  if (!isIncomplete(src)) return null;
  const { lot, item, product: p } = src;
  const receipt = receiptTextOf(lot.note);
  const named = p ? productTitle(p) : item.householdId ? item.name : null;
  const text = receipt ?? named;
  if (!text) return null;
  const store = lot.note?.match(NOTE_STORE)?.[1].trim() || null;
  const written = p?.packSize && p.packUnit ? { size: p.packSize, unit: p.packUnit } : packFromText(text);
  // Fiyat kaydın tamamınındır; kaç paket olduğu bilinmiyorsa aramaya verilmez
  const packs = isCountUnit(lot.unit) ? lot.quantity / (piecesFromText(receipt) ?? 1) : null;
  return {
    id: lot.id,
    version: lot.version,
    label: text,
    quantity: lot.quantity,
    unit: lot.unit,
    category: item.category === "Gıda" || isFoodRecord(item, lot.unit) ? "Gıda" : (item.category as ReceiptCategory),
    market: detectMarket(store),
    store,
    question: {
      text: text.slice(0, 120),
      name: receipt && named ? named.slice(0, 120) : null,
      brand: null,
      unitPrice: lot.price && packs && Number.isInteger(packs) ? Math.round((lot.price / packs) * 100) / 100 : null,
      size: written ? `${written.size} ${written.unit}` : null,
    },
  };
}

/** Kayıtta yazan boyutla çelişen adaylar elenir. */
export function fittingCandidates(row: FillRow, candidates: readonly LookupCandidate[]): LookupCandidate[] {
  const [, size, unit] = row.question.size?.match(/^([\d.]+) (.+)$/) ?? [];
  const written = { packSize: size ? Number(size) : null, packUnit: (unit ?? null) as ReceiptLine["packUnit"] };
  return candidates.filter((c) => fitsPrintedSize(c, written));
}

/** Bulunan ürün → kaydın yeni ürünü ve miktarı. "100'lü" paket 100 adet girildiyse 1 pakete çevrilir. */
export function fillFromCandidate(row: FillRow, c: LookupCandidate): LinkFill {
  const pieces = row.category === "Gıda" && isCountUnit(row.unit) ? piecesFromText(row.question.text) : null;
  const current = pieces && c.units !== pieces && row.quantity % pieces === 0 ? { quantity: row.quantity / pieces, unit: "paket" } : { quantity: row.quantity, unit: row.unit };
  return fillFromLink({ ...c, category: row.category, catalogItemId: null, foundOn: null }, current);
}
