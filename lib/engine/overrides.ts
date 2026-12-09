/**
 * Kullanıcı düzeltmesi (SPEC §5.3, AC-ENG-04): elle değiştirilen hedef "elle" etiketi alır ve yeniden hesaplamada korunur;
 * "sıfırla" ile motorun hesapladığı değere döner. Motor her seferinde hedefi baştan hesaplar; bu modül saklanan
 * düzeltmeleri hesaplanan hedeflerin üstüne uygular ve hesaplanan değeri ayrıca taşır.
 */
import { fmt } from "./format";
import { packFor, repack } from "./pack";
import { fixFloat } from "./round";
import type { CatalogItemInput, PackInfo, PreferredPack, Priority, Target } from "./types";

/** Veritabanında hedefle birlikte saklanan düzeltme (target.is_override, override_quantity, override_note). */
export interface StoredTargetOverride {
  slug: string;
  isOverride: boolean;
  overrideQuantity: number | null;
  overrideNote?: string | null;
}

export interface EffectiveTarget extends Target {
  /** Elle değiştirildi ("elle" etiketi) */
  isOverride: boolean;
  /** Motorun hesapladığı miktar; "sıfırla" bu değere döner. Motor bu kalem için hedef üretmediyse 0 */
  computedQuantity: number;
  /** Motorun hesapladığı paket bilgisi */
  computedPack?: PackInfo;
  /** Motorun gerekçesi (düzeltme yokken `reason` ile aynı) */
  computedReason: string;
  overrideNote?: string;
}

export interface ApplyOverridesOptions {
  /** Verilirse, motorun hedef üretmediği kalemlerdeki düzeltmeler de (ör. içe aktarılan hane kalemleri) hedef olur */
  catalog?: CatalogItemInput[];
  preferredPacks?: Record<string, PreferredPack>;
  nominalVoltage?: number;
}

/** Geçerli bir düzeltme mi: işaretli ve miktarı sayı. */
export function isActiveOverride(s: StoredTargetOverride | undefined): s is StoredTargetOverride & { overrideQuantity: number } {
  return !!s && s.isOverride && typeof s.overrideQuantity === "number" && Number.isFinite(s.overrideQuantity) && s.overrideQuantity >= 0;
}

function withOverride(t: Target, s: StoredTargetOverride & { overrideQuantity: number }, nominalVoltage: number): EffectiveTarget {
  const quantity = fixFloat(s.overrideQuantity);
  const out: EffectiveTarget = {
    ...t,
    quantity,
    reason: `Elle değiştirildi: ${fmt(quantity)} ${t.unit} (hesaplanan: ${fmt(t.quantity)} ${t.unit}). ${t.reason}`,
    trace: [...t.trace, { label: "Elle girilen hedef", value: quantity, unit: t.unit, overridden: true }],
    isOverride: true,
    computedQuantity: t.quantity,
    computedReason: t.reason,
  };
  if (t.pack) {
    out.computedPack = t.pack;
    out.pack = repack(quantity, t.unit, t.pack, nominalVoltage);
  }
  if (s.overrideNote) out.overrideNote = s.overrideNote;
  return out;
}

function asComputed(t: Target): EffectiveTarget {
  const out: EffectiveTarget = { ...t, isOverride: false, computedQuantity: t.quantity, computedReason: t.reason };
  if (t.pack) out.computedPack = t.pack;
  return out;
}

const PRIORITY_RANK: Record<Priority, number> = { kritik: 0, onemli: 1, iyi: 2, doktora: 3 };

/**
 * Hesaplanan hedeflere saklanan düzeltmeleri uygular. Sıra hesaplanan sıradır; yalnızca düzeltmesi olan
 * (motorun üretmediği) kalemler sona, önceliğe ve slug'a göre eklenir (katalog verilmişse).
 */
export function applyOverrides(
  computed: Target[],
  stored: StoredTargetOverride[],
  options: ApplyOverridesOptions = {},
): EffectiveTarget[] {
  const nominalVoltage = options.nominalVoltage ?? 3.7;
  const bySlug = new Map(stored.map((s) => [s.slug, s]));
  const out = computed.map((t) => {
    const s = bySlug.get(t.slug);
    return isActiveOverride(s) ? withOverride(t, s, nominalVoltage) : asComputed(t);
  });

  if (options.catalog) {
    const computedSlugs = new Set(computed.map((t) => t.slug));
    const catalogBySlug = new Map(options.catalog.map((i) => [i.slug, i]));
    const extras: EffectiveTarget[] = [];
    for (const s of stored) {
      if (computedSlugs.has(s.slug) || !isActiveOverride(s)) continue;
      const item = catalogBySlug.get(s.slug);
      if (!item) continue;
      const quantity = fixFloat(s.overrideQuantity);
      const extra: EffectiveTarget = {
        slug: s.slug,
        quantity,
        unit: item.unit,
        priority: item.defaultPriority,
        reason: `Elle girildi: ${fmt(quantity)} ${item.unit}. Bu plan için hesaplanan hedef yok.`,
        trace: [{ label: "Elle girilen hedef", value: quantity, unit: item.unit, overridden: true }],
        isOverride: true,
        computedQuantity: 0,
        computedReason: "",
      };
      const pack = packFor(quantity, item.unit, item, options.preferredPacks?.[s.slug], nominalVoltage);
      if (pack) extra.pack = pack;
      if (s.overrideNote) extra.overrideNote = s.overrideNote;
      computedSlugs.add(s.slug);
      extras.push(extra);
    }
    extras.sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
    out.push(...extras);
  }
  return out;
}

/** "Sıfırla": hedefi motorun hesapladığı değere döndürür (gerekçe, iz ve paket dahil). */
export function resetOverride(target: EffectiveTarget): EffectiveTarget {
  if (!target.isOverride) return target;
  const trace = target.trace.filter((s) => !(s.label === "Elle girilen hedef" && s.overridden));
  const out: EffectiveTarget = {
    ...target,
    quantity: target.computedQuantity,
    reason: target.computedReason,
    trace,
    isOverride: false,
  };
  delete out.overrideNote;
  if (target.computedPack) out.pack = target.computedPack;
  else delete out.pack;
  return out;
}

/** Saklanan düzeltmeyi temizler ("sıfırla" sonrası veritabanına yazılacak satır). */
export function clearOverride(stored: StoredTargetOverride): StoredTargetOverride {
  return { slug: stored.slug, isOverride: false, overrideQuantity: null, overrideNote: null };
}
