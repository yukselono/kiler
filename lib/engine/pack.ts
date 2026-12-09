/**
 * Paket yuvarlama (SPEC §5.3): hedef miktar değişmez, paket bilgisi ek bilgidir (105 L → 21 × 5 L).
 * Öncelik: hanenin tercih ettiği ürün paketi, yoksa katalog paketi. Kalori hedeflerinde paket kalorisi kullanılır.
 */
import { ceilInt, fixFloat } from "./round";
import type { CatalogItemInput, PackInfo, PreferredPack } from "./types";
import { convertUnit, normalizeUnit } from "./units";

/** Kalori hedefi için paket kalorisi: tercih edilen paketin kalorisi → tercih edilen paketin boyutu × katalog kalori yoğunluğu → katalog paketi. */
function kcalPack(item: CatalogItemInput, preferred: PreferredPack | undefined, nominalVoltage: number) {
  if (preferred?.kcalPerPack && preferred.kcalPerPack > 0) {
    return { kcalPerPack: preferred.kcalPerPack, name: preferred.name };
  }
  const catalogKcal = item.kcalPerPack && item.kcalPerPack > 0 ? item.kcalPerPack : null;
  if (preferred && catalogKcal && item.packSize && item.packSize > 0 && item.packUnit && preferred.size > 0) {
    const inCatalogUnit = convertUnit(preferred.size, preferred.unit, item.packUnit, nominalVoltage);
    if (inCatalogUnit != null && inCatalogUnit > 0) {
      return { kcalPerPack: fixFloat((inCatalogUnit / item.packSize) * catalogKcal), name: preferred.name };
    }
  }
  return catalogKcal ? { kcalPerPack: catalogKcal, name: undefined } : null;
}

/**
 * Hedef için paket bilgisi; uygun paket yoksa undefined.
 * Ölçü birimleri dönüştürülür (L hedef + 500 ml paket → n × 500 ml; Wh hedef + mAh paket).
 */
export function packFor(
  quantity: number,
  unit: string,
  item: CatalogItemInput,
  preferred?: PreferredPack,
  nominalVoltage = 3.7,
): PackInfo | undefined {
  if (!(quantity > 0)) return undefined;
  if (normalizeUnit(unit) === "kcal") {
    const k = kcalPack(item, preferred, nominalVoltage);
    if (!k) return undefined;
    const pack: PackInfo = { size: k.kcalPerPack, unit: "kcal", count: ceilInt(quantity / k.kcalPerPack) };
    if (k.name) pack.productName = k.name;
    return pack;
  }
  const candidates: { size: number; unit: string; name?: string }[] = [];
  if (preferred) candidates.push({ size: preferred.size, unit: preferred.unit, name: preferred.name });
  if (item.packSize && item.packUnit) candidates.push({ size: item.packSize, unit: item.packUnit });
  for (const c of candidates) {
    if (!(c.size > 0) || !c.unit) continue;
    const inPackUnit = convertUnit(quantity, unit, c.unit, nominalVoltage);
    if (inPackUnit == null) continue;
    const pack: PackInfo = { size: c.size, unit: c.unit, count: ceilInt(inPackUnit / c.size) };
    if (c.name) pack.productName = c.name;
    return pack;
  }
  return undefined;
}

/**
 * Var olan paket bilgisini yeni miktara göre yeniden sayar (elle değiştirilen hedefler için).
 * Birim paket birimine çevrilemiyorsa (ör. "adet" kartuş hedefi + "g" kartuş paketi) her birim bir pakettir.
 */
export function repack(quantity: number, unit: string, pack: PackInfo, nominalVoltage = 3.7): PackInfo {
  if (!(quantity > 0)) return { ...pack, count: 0 };
  const inPackUnit = convertUnit(quantity, unit, pack.unit, nominalVoltage);
  const count = inPackUnit != null && pack.size > 0 ? ceilInt(inPackUnit / pack.size) : ceilInt(quantity);
  return { ...pack, count };
}
