/**
 * Envanterde olup planda karşılığına sayılmayan kayıtlar (SPEC §5.4). İki neden:
 * - "unit": kayıt doğru kalemde ama miktarı hedefin birimine çevrilemiyor ("10 L" kedi kumu ↔ kg hedef).
 * - "item": kayıt başka bir kalemde duruyor ama adı plandaki eksik kalemi anlatıyor (haneye özel "Kedi kumu" ↔
 *   "Acil tuvalet: topaklaşan kedi kumu"). Ad benzerliği kesin olmadığı için kendiliğinden sayılmaz, kullanıcıya sorulur.
 */
import type { StockLine } from "@/lib/engine/types";
import { normalizeUnit } from "@/lib/engine/units";
import { CATALOG_ALIASES, createMatcher, normalizeForMatch } from "@/lib/import/mapping";

export interface UncountedLotInput {
  id: string;
  title: string;
  /** Fiş ya da faturadan eklendiyse belgedeki satır */
  receiptText: string | null;
  itemId: string;
  itemName: string;
  category: string;
  quantity: number;
  unit: string;
  location: string | null;
  inBag: boolean;
  /** Kullanıcının gizlediği öneriler (kalem kimlikleri) */
  notItemIds: readonly string[];
}

export interface UncountedItem {
  id: string;
  slug: string;
  name: string;
  category: string;
  unit: string;
  packUnit: string | null;
  /** Haneye özel kalem */
  own: boolean;
}

export interface UncountedLot {
  reason: "unit" | "item";
  lotId: string;
  title: string;
  quantity: number;
  unit: string;
  location: string | null;
  /** Sayılması gereken plan kalemi */
  itemId: string;
  itemName: string;
  /** Miktarın yazılacağı birim (yalnızca "unit") */
  askUnit: string;
}

type Line = Pick<StockLine, "gap" | "lots"> & { catalogItemId: string; target: Pick<StockLine["target"], "unit"> };

/** Kendi kalemini de anlatan ada dokunulmaz; başka hedefe ancak çok benzeyen ad önerilir. */
const OWN_MAX = 0.6;
const OTHER_MIN = 0.9;

/** Kullanıcının ambalajda bulabileceği birim: kalori yerine paketin ölçüsü, Wh yerine mAh. */
export function askUnitFor(targetUnit: string, packUnit: string | null): string {
  const u = normalizeUnit(targetUnit);
  if (u === "Wh") return "mAh";
  return u === "kcal" ? normalizeUnit(packUnit ?? "g") : u;
}

export function findUncounted(input: { lines: readonly Line[]; lots: readonly UncountedLotInput[]; items: readonly UncountedItem[]; evacuation: boolean }): UncountedLot[] {
  const itemById = new Map(input.items.map((i) => [i.id, i]));
  const lineByItem = new Map(input.lines.map((l) => [l.catalogItemId, l]));
  const lotById = new Map(input.lots.map((l) => [l.id, l]));
  const out: UncountedLot[] = [];
  const push = (reason: UncountedLot["reason"], lot: UncountedLotInput, item: UncountedItem, line: Line) =>
    out.push({
      reason,
      lotId: lot.id,
      title: lot.title,
      quantity: lot.quantity,
      unit: lot.unit,
      location: lot.location,
      itemId: item.id,
      itemName: item.name,
      askUnit: askUnitFor(line.target.unit, item.packUnit),
    });

  for (const line of input.lines) {
    const item = itemById.get(line.catalogItemId);
    if (!item || line.gap <= 0) continue;
    for (const c of line.lots) {
      const lot = c.state === "unconvertible" ? lotById.get(c.lotId) : undefined;
      if (lot && lot.quantity > 0) push("unit", lot, item, line);
    }
  }

  // Ortak katalogdaki kalemler: haneye özel kalem kendi adıyla zaten birebir eşleşir, aday olamaz
  const shared = input.items.filter((i) => !i.own);
  const matcher = createMatcher(shared);
  const phrases = shared.flatMap((i) => (CATALOG_ALIASES[i.slug] ?? []).map((a) => ({ i, words: normalizeForMatch(a).split(" ") }))).filter((p) => p.words.length > 1);
  const guess = (name: string, category: string): { item: UncountedItem; score: number } | null => {
    const m = matcher.match(name, category).match;
    if (m) return m;
    // Markalı ad: "Ever Clean kedi kumu" içinde "kedi kumu" geçer
    const have = new Set(normalizeForMatch(name).split(" "));
    const hit = phrases.find((p) => p.i.category === category && p.words.every((w) => have.has(w)));
    return hit ? { item: hit.i, score: OTHER_MIN } : null;
  };

  for (const lot of input.lots) {
    // Çanta planına yalnızca çantadakiler sayılır: dışarıdaki kayıt eksik değil, çantaya konmamıştır
    if (lot.quantity <= 0 || (input.evacuation && !lot.inBag)) continue;
    const planned = lineByItem.has(lot.itemId);
    const own = itemById.get(lot.itemId);
    for (const name of new Set([lot.title, lot.receiptText, lot.itemName])) {
      if (!name) continue;
      const g = guess(name, lot.category);
      if (!g || g.item.id === lot.itemId || lot.notItemIds.includes(g.item.id)) continue;
      const line = lineByItem.get(g.item.id);
      if (!line || line.gap <= 0) continue;
      // Kayıt planda başka bir kaleme sayılıyorsa çok emin olmadan yerinden oynatılması önerilmez
      if (planned && (g.score < OTHER_MIN || !own || own.own || matcher.score(name, own) >= OWN_MAX)) continue;
      push("item", lot, g.item, line);
      break;
    }
  }
  return out;
}
