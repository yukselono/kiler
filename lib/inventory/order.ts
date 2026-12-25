/** Envanter listesinin sırası (saf): liste ve ürün sayfasındaki "sonraki / önceki" aynı sırayı kullanır. */

export type InventoryView = "liste" | "konum";

interface OrderRow {
  item: { category: string };
  location: { name: string } | null;
  daysLeft: number | null;
}

export const NO_LOCATION = "Konum yok";

/** Gruplar: listede kategoriler katalog sırasında (`rows` öyle gelir), konum görünümünde konumlar kendi sırasında. Grup içinde tarihi en yakın üstte. */
export function groupRows<T extends OrderRow>(rows: readonly T[], view: InventoryView = "liste", locations: readonly string[] = []): [string, T[]][] {
  const keyOf = (r: T) => (view === "konum" ? (r.location?.name ?? NO_LOCATION) : r.item.category);
  const groups = new Map<string, T[]>((view === "konum" ? [...locations, NO_LOCATION] : rows.map(keyOf)).map((k) => [k, []]));
  for (const r of [...rows].sort((a, b) => (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9))) {
    const key = keyOf(r);
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups].filter(([, items]) => items.length);
}
