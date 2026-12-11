/**
 * Katalog kalemi seçimi için saf yardımcılar (istemci ve testler): arama, elle yazılan satır için öneri, siparişten ya
 * da listeden stoğa geçen miktar.
 */
import { normalizeTr } from "@/lib/dates";
import { convertUnit, isCountUnit, normalizeUnit } from "@/lib/engine/units";
import { listTitleMatches } from "@/lib/list-settle";
import { defaultLotUnit, roundQty } from "@/lib/offline/view";

export interface PickerItem {
  id: string;
  name: string;
  category: string;
}

const MAX_RESULTS = 40;

/** Ada ve kategoriye göre arar; tüm kelimeler geçmeli. Ad ya da bir kelimesi aramayla başlayanlar önce. */
export function searchCatalog<T extends PickerItem>(items: readonly T[], query: string): T[] {
  const words = normalizeTr(query).split(/\s+/).filter(Boolean);
  if (!words.length) return items.slice(0, MAX_RESULTS);
  const scored: { item: T; score: number }[] = [];
  for (const item of items) {
    const name = normalizeTr(item.name);
    const hay = `${name} ${normalizeTr(item.category)}`;
    if (!words.every((w) => hay.includes(w))) continue;
    const score = name.startsWith(words[0]) ? 0 : name.includes(` ${words[0]}`) ? 1 : 2;
    scored.push({ item, score });
  }
  return scored
    .sort((a, b) => a.score - b.score || a.item.name.localeCompare(b.item.name, "tr"))
    .slice(0, MAX_RESULTS)
    .map((s) => s.item);
}

/** Adın sonundaki miktar: listeden verilen siparişte birim başlığa yazılır ("su (20 L)"). */
const AMOUNT_SUFFIX = /\s*\((\d+(?:[.,]\d+)?) ([^()\d]+)\)$/;

/** Elle yazılan liste ya da sipariş satırının anlattığı kalem ("düdük" → Düdük). Birden çok kaleme uyuyorsa ("pil") önerilmez. */
export function suggestItem<T extends PickerItem>(items: readonly T[], title: string): T | null {
  const name = title.replace(AMOUNT_SUFFIX, "");
  const found = items.filter((i) => listTitleMatches(name, { name: null, brand: null, itemName: i.name }));
  return found.length === 1 ? found[0] : null;
}

export interface StockDefaults {
  unit: string;
  /** +/- düğmelerinin adımı */
  step: number;
  quantity: number;
}

type Packed = { unit: string; packSize: number | null; packUnit: string | null };

/**
 * Sipariş satırından lot miktarı önerisi: ölçü birimli kalemde adet × paket (6 × 5 L su → 30 L), sayım biriminde
 * adet, kaloriyle ölçülen kalemde paket adedi. Kullanıcı çekmecede değiştirebilir.
 */
export function receiveDefaults(item: Packed, lineQuantity: number): StockDefaults {
  const info = defaultLotUnit(item, null);
  const count = lineQuantity > 0 ? lineQuantity : 1;
  if (info.step > 1) return { unit: info.unit, step: info.step, quantity: roundQty(count * info.step) };
  return { unit: info.unit, step: 1, quantity: roundQty(count) };
}

/**
 * Alınan liste satırından lot miktarı önerisi. Satır kalemin ölçüsündeyse miktar aynen gelir (20 L su → 20 L); "5 paket"
 * gibi sayılan miktar `receiveDefaults` ile çevrilir. Çevrilemeyen ölçüde ("250 g" → adet) bir paketten başlanır.
 */
export function listStockDefaults(item: Packed, row: { quantity: number; unit: string }): StockDefaults {
  const { unit, step, initial } = defaultLotUnit(item, null);
  if (normalizeUnit(row.unit) === unit) return { unit, step, quantity: roundQty(row.quantity) };
  if (isCountUnit(row.unit)) return receiveDefaults(item, row.quantity);
  const converted = convertUnit(row.quantity, row.unit, unit);
  return { unit, step, quantity: converted ? roundQty(converted) : initial };
}

/**
 * Teslim alınan sipariş satırından lot miktarı önerisi. Miktar başlıktaysa oradan gelir ("İçme suyu (20 L)", 1 adet →
 * 20 L); kalemin birimine çevrilemiyorsa ("Bez (4 beden)") satırın adedine bakılır.
 */
export function orderStockDefaults(item: Packed, line: { title: string; quantity: number }): StockDefaults {
  const amount = line.title.match(AMOUNT_SUFFIX);
  if (amount) {
    const unit = amount[2];
    if (isCountUnit(unit) || convertUnit(1, unit, defaultLotUnit(item, null).unit) !== null)
      return listStockDefaults(item, { quantity: Number(amount[1].replace(",", ".")) * line.quantity, unit });
  }
  return receiveDefaults(item, line.quantity);
}
