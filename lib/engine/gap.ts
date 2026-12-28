/**
 * Geçerli stok ve eksik (SPEC §5.4, §18; AC-INV-02).
 * - Ev planı: active | opened | in_bag lotlar; acil çanta planı: yalnızca in_bag lotlar.
 * - Etkin tarih = min(SKT/STT/TETT tarihi, açılış + "açıldıktan sonra X gün") (açılmışsa). Tarih yoksa tam sayılır.
 * - Tarihi geçmiş: STT/SKT (ve açıldıktan sonraki süresi dolan) sayılmaz; TETT `params.stock.expiredTett`'e göre.
 * - Plan bitmeden dolacak (today ≤ tarih < plan sonu): `params.stock.expiringBeforePlanEnd` (varsayılan: sayılmaz).
 * - Lot birimi hedef birimine çevrilir (L↔ml, kg↔g, Wh↔mAh, sayım birimi × paket boyutu, paket kalorisi).
 * - Gaz kartuşu kalemlerinde (SPEC §6.4) yalnızca ocağın valf tipine uyan lotlar sayılır; uymayanlar "mismatch".
 */
import { addDays, diffDays } from "@/lib/dates";
import { fmt } from "./format";
import type { Params } from "./params";
import { fixFloat } from "./round";
import type { CatalogItemInput, LotContribution, LotInput, LotStockState, StockLine, Target } from "./types";
import { convertUnit, isCountUnit, normalizeUnit } from "./units";
import { isValveConsumable, lotValveType, resolveStoveValve, valveLabel, valveMatches } from "./valve";

export interface ComputeStockInput {
  targets: Target[];
  lots: LotInput[];
  /** YYYY-MM-DD */
  today: string;
  /** Plan süresi (gün) */
  days: number;
  evacuation: boolean;
  params: Params;
  catalog: CatalogItemInput[];
  /** Hanenin kamp ocağı valf tipi (yoksa katalogdaki kamp ocağının tipi varsayılır) */
  stoveValveType?: string | null;
}

type PackSpec = { size: number; unit: string };
/** Dönüşümde kullanılan katalog alanları: tipik paket ve kalorisi */
type PackItem = Pick<CatalogItemInput, "packSize" | "packUnit" | "kcalPerPack">;

function productPack(lot: LotInput): PackSpec | null {
  const p = lot.product;
  return p?.packSize && p.packSize > 0 && p.packUnit ? { size: p.packSize, unit: p.packUnit } : null;
}

function catalogPack(item: PackItem | undefined): PackSpec | null {
  return item?.packSize && item.packSize > 0 && item.packUnit ? { size: item.packSize, unit: item.packUnit } : null;
}

/** Kalori hedefi: sayım lotu × paket kalorisi; ölçü lotu (g, ml…) × paket kalorisi / paket boyutu. */
function lotKcal(lot: LotInput, item: PackItem | undefined, nominalVoltage: number): number | null {
  const unit = normalizeUnit(lot.unit);
  const prodPack = productPack(lot);
  const catPack = catalogPack(item);
  const prodKcal = lot.product?.kcalPerPack != null && lot.product.kcalPerPack >= 0 ? lot.product.kcalPerPack : null; // 0: çay, tuz
  const catKcal = item?.kcalPerPack && item.kcalPerPack > 0 ? item.kcalPerPack : null;

  if (isCountUnit(unit)) {
    let perPack = prodKcal;
    // Ürünün kalorisi yok ama boyutu var: katalogdaki kalori yoğunluğuyla
    if (perPack == null && prodPack && catPack && catKcal) {
      const size = convertUnit(prodPack.size, prodPack.unit, catPack.unit, nominalVoltage);
      if (size != null) perPack = (size / catPack.size) * catKcal;
    }
    perPack ??= catKcal;
    return perPack != null ? lot.quantity * perPack : null;
  }

  const densities = [
    prodPack && prodKcal != null ? { ...prodPack, kcal: prodKcal } : null,
    catPack && catKcal ? { ...catPack, kcal: catKcal } : null,
  ];
  for (const d of densities) {
    if (!d) continue;
    const inPackUnit = convertUnit(lot.quantity, unit, d.unit, nominalVoltage);
    if (inPackUnit != null) return (inPackUnit / d.size) * d.kcal;
  }
  return null;
}

/**
 * Lot miktarını hedef birimine çevirir; çevrilemezse null.
 * Paket boyutu: ürünün paketi, yoksa katalog paketi.
 */
export function convertLotToTargetUnit(
  lot: LotInput,
  targetUnit: string,
  item: PackItem | undefined,
  nominalVoltage = 3.7,
): number | null {
  const from = normalizeUnit(lot.unit);
  const to = normalizeUnit(targetUnit);
  if (from === to) return lot.quantity;
  if (to === "kcal") return lotKcal(lot, item, nominalVoltage);

  const direct = convertUnit(lot.quantity, from, to, nominalVoltage);
  if (direct != null) return direct;

  const packs = [productPack(lot), catalogPack(item)].filter((p): p is PackSpec => p !== null);
  // Sayım birimi (paket, kutu, şişe…) × paket boyutu → hedef birimi
  if (isCountUnit(from)) {
    for (const pack of packs) {
      const perPack = convertUnit(pack.size, pack.unit, to, nominalVoltage);
      if (perPack != null) return lot.quantity * perPack;
    }
  }
  // Ölçü lotu → paket sayısı (ör. 450 g → kartuş adedi)
  if (isCountUnit(to)) {
    for (const pack of packs) {
      const inPackUnit = convertUnit(lot.quantity, from, pack.unit, nominalVoltage);
      if (inPackUnit != null) return inPackUnit / pack.size;
    }
  }
  // İki sayım birimi, paketin içinde kaç tane olduğu bilinmiyor: 1'e 1 (ör. "1 adet" → "1 set", "2 paket" → 2 kartuş)
  if (isCountUnit(from) && isCountUnit(to)) return lot.quantity;
  return null;
}

/**
 * Tek kaydın sayılabilecek en yüksek kalorisi. Paketle sayılanda ~57 kg, tartıyla ya da kaloriyle girilende ~115 kg kuru
 * gıda: üstü evde stok değil, yanlış miktar ya da birimdir. Fazla göstermek eksik göstermekten tehlikelidir.
 */
export const MAX_LOT_KCAL = { counted: 200_000, measured: 400_000 } as const;

/** Bu plana sayılabilecek durumda mı. */
export function isEligibleLot(lot: Pick<LotInput, "status">, evacuation: boolean): boolean {
  if (evacuation) return lot.status === "in_bag";
  return lot.status === "active" || lot.status === "opened" || lot.status === "in_bag";
}

export interface LotExpiry {
  /** Etkin tarih; yoksa null (tarih takibi yok → tam sayılır) */
  date: string | null;
  /** Etkin tarih "açıldıktan sonra X gün" kuralından geliyor */
  fromOpening: boolean;
}

/** Etkin son tarih: STT/TETT/SKT tarihi ile (açılmışsa) açılış + X gün'ün erkeni. "Kontrol" ve "yok" türlerinde tarih yok sayılır. */
export function effectiveExpiry(lot: LotInput): LotExpiry {
  const dated = lot.dateType === "STT" || lot.dateType === "TETT" || lot.dateType === "SKT";
  const dateExpiry = dated && lot.expiresOn ? lot.expiresOn : null;
  const openExpiry =
    lot.status === "opened" && lot.openedOn && lot.useWithinDaysAfterOpen != null
      ? addDays(lot.openedOn, lot.useWithinDaysAfterOpen)
      : null;
  if (dateExpiry && openExpiry) {
    return openExpiry < dateExpiry ? { date: openExpiry, fromOpening: true } : { date: dateExpiry, fromOpening: false };
  }
  if (openExpiry) return { date: openExpiry, fromOpening: true };
  return { date: dateExpiry, fromOpening: false };
}

interface LotEvaluation extends LotContribution {
  /** Plan bitmeden dolacak, sayılmayan kısım */
  expiringUncounted: number;
  /** Tarihi geçmiş (STT/SKT/açılış) miktar */
  expiredAmount: number;
  /** Tarihi geçmiş TETT miktarı */
  expiredTettAmount: number;
}

export function evaluateLot(
  lot: LotInput,
  target: Pick<Target, "unit">,
  item: PackItem | undefined,
  opts: { today: string; planEnd: string; days: number; evacuation: boolean; params: Params },
): LotEvaluation {
  const expiry = effectiveExpiry(lot);
  const base = { lotId: lot.id, effectiveExpiry: expiry.date, expiringUncounted: 0, expiredAmount: 0, expiredTettAmount: 0 };
  const converted = convertLotToTargetUnit(lot, target.unit, item, opts.params.energy.nominalVoltage);
  const amount = converted == null ? 0 : fixFloat(Math.max(0, converted));
  const result = (state: LotStockState, counted: number, extra: Partial<LotEvaluation> = {}): LotEvaluation => ({
    ...base,
    state,
    counted: fixFloat(counted),
    amount,
    ...extra,
  });

  if (!isEligibleLot(lot, opts.evacuation)) return result("excluded", 0);
  if (converted == null) return result("unconvertible", 0);
  if (normalizeUnit(target.unit) === "kcal" && amount > (isCountUnit(lot.unit) ? MAX_LOT_KCAL.counted : MAX_LOT_KCAL.measured)) return result("implausible", 0);
  if (!expiry.date) return result("valid", amount);

  if (expiry.date < opts.today) {
    if (lot.dateType === "TETT" && !expiry.fromOpening) {
      const counted = opts.params.stock.expiredTett === "count" ? amount : 0;
      return result("expired", counted, { expiredTettAmount: amount });
    }
    return result("expired", 0, { expiredAmount: amount });
  }

  if (expiry.date < opts.planEnd) {
    const mode = opts.params.stock.expiringBeforePlanEnd;
    let counted = 0;
    if (mode === "full") counted = amount;
    else if (mode === "partial" && opts.days > 0) {
      counted = Math.min(amount, (amount * diffDays(opts.today, expiry.date)) / opts.days);
    }
    return result("expiring", counted, { expiringUncounted: fixFloat(amount - counted) });
  }
  return result("valid", amount);
}

/** Hedef başına geçerli stok, yakında dolacak, tarihi geçmiş, eksik ve karşılanma oranı. Satırlar hedef sırasıyla. */
export function computeStock(input: ComputeStockInput): StockLine[] {
  const planEnd = addDays(input.today, input.days);
  const catalogBySlug = new Map(input.catalog.map((i) => [i.slug, i]));
  const lotsBySlug = new Map<string, LotInput[]>();
  for (const lot of input.lots) {
    const list = lotsBySlug.get(lot.slug);
    if (list) list.push(lot);
    else lotsBySlug.set(lot.slug, [lot]);
  }
  const opts = { today: input.today, planEnd, days: input.days, evacuation: input.evacuation, params: input.params };
  const stove = resolveStoveValve(input.stoveValveType, input.catalog);

  return input.targets.map((target) => {
    const item = catalogBySlug.get(target.slug);
    const checkValve = !!stove.type && isValveConsumable(item);
    let mismatched = 0;
    const evaluations = (lotsBySlug.get(target.slug) ?? []).map((lot) => {
      const e = evaluateLot(lot, target, item, opts);
      if (!checkValve || e.state === "excluded" || e.state === "unconvertible") return e;
      if (valveMatches(stove.type, lotValveType(lot.valveType, item))) return e;
      mismatched += e.amount;
      return { ...e, state: "mismatch" as const, counted: 0, expiringUncounted: 0, expiredAmount: 0, expiredTettAmount: 0 };
    });
    // İlk giren ilk çıkar: tarihi en yakın önce, tarihsizler sonda
    evaluations.sort((a, b) => {
      const ea = a.effectiveExpiry ?? "9999-12-31";
      const eb = b.effectiveExpiry ?? "9999-12-31";
      return ea < eb ? -1 : ea > eb ? 1 : a.lotId < b.lotId ? -1 : a.lotId > b.lotId ? 1 : 0;
    });
    let current = 0;
    let expiringSoon = 0;
    let expired = 0;
    let expiredTett = 0;
    const lots: LotContribution[] = [];
    for (const e of evaluations) {
      current += e.counted;
      expiringSoon += e.expiringUncounted;
      expired += e.expiredAmount;
      expiredTett += e.expiredTettAmount;
      lots.push({ lotId: e.lotId, state: e.state, counted: e.counted, amount: e.amount, effectiveExpiry: e.effectiveExpiry });
    }
    current = fixFloat(current);
    const gap = fixFloat(Math.max(0, target.quantity - current));
    const ratio = target.quantity > 0 ? fixFloat(Math.min(1, current / target.quantity)) : 1;
    const line: StockLine = {
      slug: target.slug,
      target,
      current,
      expiringSoon: fixFloat(expiringSoon),
      expired: fixFloat(expired),
      expiredTett: fixFloat(expiredTett),
      gap,
      ratio,
      lots,
    };
    if (mismatched > 0) {
      line.mismatched = fixFloat(mismatched);
      line.stockNote = `${fmt(mismatched)} ${target.unit} kartuş ocağın valf tipine (${valveLabel(stove.type)}) uymuyor; sayılmadı.`;
    }
    return line;
  });
}
