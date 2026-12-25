/**
 * Listedeki satırların plandaki eksikle uyumu (SPEC §5.6). Eksik başka yoldan kapanınca (başka gıda alındı, stok elle
 * düzeltildi) plandan eklenmiş satır listede eski miktarıyla kalır ve fazla aldırır. Satırlar kendiliğinden değişmez:
 * önerilir, kullanıcı onaylar ve geri alabilir. Elle yazılan ve döner kilerin eklediği satırlara dokunulmaz.
 */
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { type ListItem, listItem } from "@/lib/db/schema";
import { formatNumber } from "@/lib/i18n/tr";
import { gapToListInput } from "@/lib/list-input";
import { pickByTitle } from "@/lib/plan/picks";
import { type HouseholdModel } from "./model";
import { ROTATION_NOTE } from "./rotation-autopilot";
import { computePlanStock, loadStockLots, loadTargetRows } from "./targets";

export interface ListFit {
  id: string;
  title: string;
  quantity: number;
  unit: string;
  /** Plana yeten miktar; 0 → artık gerekmiyor */
  needed: number;
  note: string | null;
}

/**
 * Bir plan kaleminin satırları: genel satır ("38 paket") ve seçilmiş ürünler ("8 adet Barbunya pilaki"). İkisi birlikteyse
 * genel satıra yalnızca ürünlerden kalan eksik düşer.
 */
function fitRows(rows: readonly ListItem[], gap: number, toInput: (gap: number) => { quantity: number; unit: string; note?: string | null }): ListFit[] {
  const fit = (r: ListItem, needed: number, note: string | null) => ({ id: r.id, title: r.title, quantity: r.quantity, unit: r.unit, needed, note });
  if (gap <= 0) return rows.map((r) => fit(r, 0, r.note));
  const picks = rows.flatMap((r) => {
    const p = pickByTitle(r.title);
    return p && r.unit === "adet" ? [{ r, kcal: p.kcal }] : [];
  });
  const total = picks.reduce((s, p) => s + p.r.quantity * p.kcal, 0);
  const out: ListFit[] = [];
  for (const { r, kcal } of picks) {
    const needed = Math.ceil((r.quantity * gap) / total - 1e-9);
    if (total > gap && needed < r.quantity) out.push(fit(r, needed, `≈ ${formatNumber(needed * kcal, 0)} kcal`));
  }
  const rest = gap - total;
  const wanted = rest > 0 ? toInput(rest) : null;
  for (const r of rows) {
    if (picks.some((p) => p.r === r)) continue;
    if (!wanted) out.push(fit(r, 0, r.note));
    else if (r.unit === wanted.unit && r.quantity > wanted.quantity + 1e-6) out.push(fit(r, wanted.quantity, wanted.note ?? null));
  }
  return out;
}

export async function listFits(db: Db, model: HouseholdModel, today: string): Promise<ListFit[]> {
  const open = (
    await db
      .select()
      .from(listItem)
      .where(and(eq(listItem.householdId, model.household.id), eq(listItem.checked, false), isNotNull(listItem.planId), isNotNull(listItem.catalogItemId)))
  ).filter((r) => !r.note?.startsWith(ROTATION_NOTE));
  if (!open.length) return [];
  const plans = model.plans.filter((p) => open.some((r) => r.planId === p.id));
  const [targets, lots] = await Promise.all([loadTargetRows(db, plans.map((p) => p.id)), loadStockLots(db, model)]);
  return plans.flatMap((p) =>
    computePlanStock(model, p, today, targets, lots).lines.flatMap((l) => {
      const rows = open.filter((r) => r.planId === p.id && r.catalogItemId === l.catalogItemId);
      if (!rows.length) return [];
      // Çantada eksik ama evde olan ürün alınmaz, çantaya konur
      return fitRows(rows, l.atHome ? 0 : l.gap, (gap) => gapToListInput({ catalogItemId: l.catalogItemId, planId: p.id, gap, unit: l.target.unit, pack: l.target.pack }));
    }),
  );
}

type ListFields = Pick<ListItem, "catalogItemId" | "planId" | "title" | "quantity" | "unit" | "store" | "link" | "note">;
export interface ListFitUndo {
  changed: { id: string; quantity: number; note: string | null }[];
  removed: ListFields[];
}

/** Önerilen değişiklikleri uygular (güncel stokla yeniden hesaplanır); önceki hali döner. */
export async function applyListFits(db: Db, model: HouseholdModel, today: string): Promise<ListFitUndo> {
  return db.transaction(async (tx) => {
    const fits = await listFits(tx, model, today);
    const undo: ListFitUndo = { changed: [], removed: [] };
    if (!fits.length) return undo;
    const rows = await tx
      .select()
      .from(listItem)
      .where(and(eq(listItem.householdId, model.household.id), eq(listItem.checked, false), inArray(listItem.id, fits.map((f) => f.id))))
      .for("update");
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const f of fits) {
      const r = byId.get(f.id);
      if (!r) continue;
      if (f.needed > 0) {
        undo.changed.push({ id: r.id, quantity: r.quantity, note: r.note });
        await tx.update(listItem).set({ quantity: f.needed, note: f.note }).where(eq(listItem.id, r.id));
      } else {
        const { catalogItemId, planId, title, quantity, unit, store, link, note } = r;
        undo.removed.push({ catalogItemId, planId, title, quantity, unit, store, link, note });
        await tx.delete(listItem).where(eq(listItem.id, r.id));
      }
    }
    return undo;
  });
}
