/**
 * Kural tipi ve ortak yardımcılar. Her kural (bağlam, katalog kalemi) alır ve bir hedef taslağı ya da null döner.
 */
import type { EngineContext } from "../context";
import { fmt } from "../format";
import { fixFloat } from "../round";
import type { CatalogItemInput, PackInfo, Priority, TraceStep } from "../types";
import { valveLabel } from "../valve";

export interface TargetDraft {
  quantity: number;
  /** Varsayılan: katalog kaleminin birimi */
  unit?: string;
  /** Varsayılan: katalogdaki öncelik */
  priority?: Priority;
  /** "Neden bu kadar?" (Türkçe) */
  reason: string;
  trace: TraceStep[];
  /** Kurala özgü paket bilgisi (ör. gaz kartuşu); yoksa genel paket yuvarlama uygulanır */
  pack?: PackInfo;
  note?: string;
}

export type Rule = (ctx: EngineContext, item: CatalogItemInput) => TargetDraft | null;

/** Katsayı hanede elle değiştirildiyse " (elle)", değilse "". */
export function elle(ctx: EngineContext, param?: string): string {
  return param && ctx.overridden.has(param) ? " (elle)" : "";
}

/** İz adımı; katsayı yolu verilirse `param` ve (elle değiştirildiyse) `overridden` işaretlenir. */
export function step(
  ctx: EngineContext,
  label: string,
  value: number | string,
  unit?: string,
  param?: string,
): TraceStep {
  const s: TraceStep = { label, value: typeof value === "number" ? fixFloat(value) : value };
  if (unit) s.unit = unit;
  if (param) {
    s.param = param;
    if (ctx.overridden.has(param)) s.overridden = true;
  }
  return s;
}

/** Katsayı değeri + birim + elle işareti: "3 L (elle)" */
export function pv(ctx: EngineContext, value: number, unit: string, param?: string): string {
  return `${fmt(value)}${unit ? ` ${unit}` : ""}${elle(ctx, param)}`;
}

/** "= 12,6 → 13 rulo" ya da "= 42 L" */
export function resultText(raw: number, quantity: number, unit: string): string {
  const r = fixFloat(raw);
  return r === quantity ? `= ${fmt(quantity)} ${unit}` : `= ${fmt(r)} → ${fmt(quantity)} ${unit}`;
}

export function personsText(n: number): string {
  return `${n} kişi`;
}

/** Katalogdaki varsayılan miktar (yoksa 1) */
export function defaultQuantity(item: CatalogItemInput): number {
  return item.defaultQuantity != null && item.defaultQuantity > 0 ? item.defaultQuantity : 1;
}

/**
 * Kartuş hedeflerinin notu: ocağın valf tipi ve yalnızca uyan kartuşların sayıldığı.
 * Valf tipi bilinmiyorsa (katalogda ve hanede yok) not yok.
 */
export function cartridgeValveNote(ctx: EngineContext): string | undefined {
  const v = ctx.stoveValve;
  if (!v.type) return undefined;
  const source = v.source === "household" ? "" : " (katalog varsayılanı; Ayarlar → Hane bilgileri'nden değiştirebilirsiniz)";
  return `Ocak valf tipi: ${valveLabel(v.type)}${source}. Stokta yalnızca bu tipe uyan kartuşlar sayılır.`;
}
