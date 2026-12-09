/**
 * Katalog kalemi seçimi için saf yardımcılar (istemci ve testler): arama ve siparişten teslim alma miktarı.
 */
import { normalizeTr } from "@/lib/dates";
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

/**
 * Sipariş satırından lot miktarı önerisi: ölçü birimli kalemde adet × paket (6 × 5 L su → 30 L), sayım biriminde
 * adet, kaloriyle ölçülen kalemde paket adedi. Kullanıcı çekmecede değiştirebilir.
 */
export function receiveDefaults(item: { unit: string; packSize: number | null; packUnit: string | null }, lineQuantity: number) {
  const info = defaultLotUnit(item, null);
  const count = lineQuantity > 0 ? lineQuantity : 1;
  if (info.step > 1) return { unit: info.unit, step: info.step, quantity: roundQty(count * info.step) };
  return { unit: info.unit, step: 1, quantity: roundQty(count) };
}
