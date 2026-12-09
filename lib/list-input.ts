/** Plan eksiğini alışveriş listesi satırına çevirir (saf; istemcide de kullanılır). */
import type { PackInfo } from "@/lib/engine/types";
import { formatNumber } from "@/lib/i18n/tr";

export interface GapLike {
  catalogItemId: string;
  planId: string;
  gap: number;
  unit: string;
  pack: PackInfo | null | undefined;
}

export interface ListAddLike {
  catalogItemId: string | null;
  planId?: string | null;
  quantity: number;
  unit: string;
  note?: string | null;
}

/**
 * Kalori ya da ağırlık hedefli kalemler (gıda) mağazada paket olarak alınır:
 * 24.255 kcal → "61 paket (≈ 24.255 kcal)". Diğerleri hedef biriminde kalır.
 */
export function gapToListInput(x: GapLike): ListAddLike {
  const p = x.pack;
  if (p && p.size > 0 && p.unit === x.unit && x.unit === "kcal") {
    const packs = Math.max(1, Math.ceil(x.gap / p.size - 1e-9));
    return {
      catalogItemId: x.catalogItemId,
      planId: x.planId,
      quantity: packs,
      unit: "paket",
      note: `≈ ${formatNumber(x.gap, 0)} kcal${p.productName ? ` · ${p.productName}` : ""}`,
    };
  }
  if (p && p.size > 0 && p.unit === x.unit && x.unit !== "adet") {
    const packs = Math.max(1, Math.ceil(x.gap / p.size - 1e-9));
    return {
      catalogItemId: x.catalogItemId,
      planId: x.planId,
      quantity: x.gap,
      unit: x.unit,
      note: `${packs} × ${formatNumber(p.size, 2)} ${p.unit}${p.productName ? ` · ${p.productName}` : ""}`,
    };
  }
  return { catalogItemId: x.catalogItemId, planId: x.planId, quantity: x.gap, unit: x.unit };
}
