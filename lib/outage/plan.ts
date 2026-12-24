/**
 * Kesinti modunun saf hesapları: önce tüketilecekler, powerbank bütçesi, kişi başı günlük pay ve
 * çevrimdışı lotların motor girdisine çevrilmesi. Sunucuda (kit hazırlanırken) ve cihazda aynı kod çalışır.
 */
import { buildContext } from "@/lib/engine/context";
import { autonomyItemKind } from "@/lib/engine/autonomy";
import { effectiveExpiry as engineExpiry } from "@/lib/engine/gap";
import { AGE_GROUP_LABEL } from "@/lib/engine/needs";
import { fixFloat, roundKcal } from "@/lib/engine/round";
import type { CatalogItemInput, EngineInput, LotInput } from "@/lib/engine/types";
import { withFoodPack } from "@/lib/inventory/food-pack";
import { receiptTextOf } from "@/lib/paste/match";
import { diffDays } from "@/lib/dates";
import type { OfflineLot } from "@/lib/offline/db";
import type { OutageKit, PetRation, RationLine } from "./types";

/* ------------------------------------------------------------------ */
/* Önce tüketilecekler                                                 */
/* ------------------------------------------------------------------ */

export type EatFirstReason = "opened" | "STT" | "TETT";

export interface EatFirstEntry<L extends EatFirstLot = EatFirstLot> {
  lot: L;
  reason: EatFirstReason;
  /** Etkin son tarih (açılmışsa açılış süresi dahil) */
  expiry: string | null;
  /** Bugünden son tarihe gün (geçmişse negatif) */
  daysLeft: number | null;
  /** TETT'i geçmiş: koklayıp bakarak tüketin */
  pastBestBefore: boolean;
}

export type EatFirstLot = Pick<
  OfflineLot,
  "id" | "catalogItemId" | "status" | "dateType" | "expiresOn" | "openedOn" | "useWithinDaysAfterOpen" | "quantity"
>;

export interface EatFirstResult<L extends EatFirstLot = EatFirstLot> {
  entries: EatFirstEntry<L>[];
  /** STT'si (son tüketim) geçmiş ya da açılış süresi dolmuş lotlar: yemeyin */
  discard: EatFirstEntry<L>[];
}

const RANK: Record<EatFirstReason, number> = { opened: 0, STT: 1, TETT: 2 };

/**
 * Kesintide önce tüketilecek gıdalar: önce açılmışlar, sonra son tüketim tarihi (STT) en yakın, sonra
 * tavsiye edilen tüketim tarihi (TETT) en yakın. Çantadaki (in_bag) lotlar evden çıkışa saklandığı için dahil
 * değildir. STT'si geçmiş ya da açıldıktan sonraki süresi dolmuş lotlar ayrı listede ("yemeyin") döner.
 * `isFood`: lotun gıda olup olmadığı (katalog kaleminden).
 */
export function eatFirst<L extends EatFirstLot>(lots: readonly L[], today: string, isFood: (lot: L) => boolean): EatFirstResult<L> {
  const entries: EatFirstEntry<L>[] = [];
  const discard: EatFirstEntry<L>[] = [];
  for (const lot of lots) {
    if (lot.status !== "active" && lot.status !== "opened") continue;
    if (!(lot.quantity > 0) || !isFood(lot)) continue;
    const reason: EatFirstReason | null =
      lot.status === "opened" ? "opened" : lot.dateType === "STT" ? "STT" : lot.dateType === "TETT" ? "TETT" : null;
    if (!reason) continue;
    const { date: expiry, fromOpening } = engineExpiry({ ...lot, slug: "", unit: "" });
    if (!expiry && reason !== "opened") continue;
    const daysLeft = expiry ? diffDays(today, expiry) : null;
    const expired = daysLeft != null && daysLeft < 0;
    // TETT geçmişse kalite düşer ama yenebilir; STT ya da "açıldıktan sonra X gün" geçmişse yenmez.
    const unsafe = expired && (fromOpening || lot.dateType !== "TETT");
    const entry: EatFirstEntry<L> = { lot, reason, expiry, daysLeft, pastBestBefore: expired && !unsafe };
    if (unsafe) discard.push(entry);
    else entries.push(entry);
  }
  const byDate = (a: EatFirstEntry<L>, b: EatFirstEntry<L>) =>
    RANK[a.reason] - RANK[b.reason] || (a.expiry ?? "9999-12-31").localeCompare(b.expiry ?? "9999-12-31") || a.lot.id.localeCompare(b.lot.id);
  entries.sort(byDate);
  discard.sort(byDate);
  return { entries, discard };
}

/* ------------------------------------------------------------------ */
/* Powerbank bütçesi                                                   */
/* ------------------------------------------------------------------ */

export interface PowerbankBudget {
  /** Etiket kapasitesi toplamı (Wh) */
  labelWh: number;
  /** Kullanılabilir (verim sonrası) Wh */
  usableWh: number;
  /** Bir telefon tam şarjı (Wh) */
  phoneChargeWh: number;
  /** Tam şarj sayısı (aşağı yuvarlanmış) */
  fullCharges: number;
  phones: number;
  /** Telefon başına tam şarj */
  chargesPerPhone: number;
  /** Günde bir tam şarjla kaç gün */
  days: number;
}

/** Toplam Wh ÷ telefon şarjı = tam şarj sayısı. Verim kayıpları (kablo, dönüştürme) düşülür. */
export function powerbankBudget(labelWh: number, opts: { phoneChargeWh: number; efficiency: number; phones: number }): PowerbankBudget {
  const usableWh = fixFloat(Math.max(0, labelWh) * opts.efficiency);
  const fullCharges = opts.phoneChargeWh > 0 ? Math.floor(fixFloat(usableWh / opts.phoneChargeWh, 6)) : 0;
  const phones = Math.max(0, opts.phones);
  const chargesPerPhone = phones > 0 ? Math.floor((fullCharges / phones) * 10) / 10 : 0;
  return {
    labelWh: fixFloat(labelWh),
    usableWh,
    phoneChargeWh: opts.phoneChargeWh,
    fullCharges,
    phones,
    chargesPerPhone,
    days: chargesPerPhone,
  };
}

/* ------------------------------------------------------------------ */
/* Kişi başı günlük pay                                                */
/* ------------------------------------------------------------------ */

/** Kişi başı su (L) ve kalori; bugünün mevsimine göre sıcak hava çarpanı `heat` ile verilir. */
export function rationGuide(input: EngineInput, heat: number): { people: RationLine[]; pets: PetRation[] } {
  const ctx = buildContext(input);
  const stress = ctx.food.stress;
  const people: RationLine[] = ctx.people.map((pc) => {
    const p = pc.person;
    const waterL = fixFloat(
      ctx.water.lines.filter((l) => l.personId === p.id).reduce((s, l) => s + l.value, 0) * heat,
      2,
    );
    const kcal = roundKcal(ctx.food.lines.filter((l) => l.personId === p.id).reduce((s, l) => s + l.value, 0) * stress);
    let note: string | undefined;
    if (pc.infant) {
      note =
        p.infantFeeding === "breast"
          ? "Anne sütü; annenin su ve kalori payı artırıldı."
          : p.infantFeeding === "formula" || p.infantFeeding === "mixed"
            ? "Mama hazırlamak için yalnızca kapalı şişe ya da kaynatılmış su."
            : "Bebek; kalori tablosuna girmez.";
    } else if (p.breastfeedingForPersonId) note = "Emziriyor: su ve kalori payı fazladan.";
    else if (pc.pregnant) note = "Hamile: kalori payı fazladan.";
    return { personId: p.id, nickname: p.nickname, group: AGE_GROUP_LABEL[pc.group], waterL, kcal, note };
  });
  const pets: PetRation[] = input.pets.map((pet) => ({
    name: pet.name?.trim() || pet.species,
    waterL: fixFloat(pet.waterLPerDay * heat, 2),
    foodG: pet.foodGPerDay,
  }));
  return { people, pets };
}

/* ------------------------------------------------------------------ */
/* Çevrimdışı lot → motor girdisi                                       */
/* ------------------------------------------------------------------ */

/** Cihazdaki lotları özerklik hesabına çevirir: yalnızca kitte motor girdisi olan kalemler. */
export function offlineLotsToInputs(
  lots: readonly OfflineLot[],
  kit: Pick<OutageKit, "items" | "productKcal" | "foodFacts">,
  products: ReadonlyMap<string, { packSize: number | null; packUnit: string | null; brand?: string | null; name?: string | null }> = new Map(),
): LotInput[] {
  const out: LotInput[] = [];
  for (const l of lots) {
    const item = kit.items[l.catalogItemId];
    if (!item) continue;
    const pr = l.productId ? products.get(l.productId) : undefined;
    const kcal = l.productId ? kit.productKcal[l.productId] : undefined;
    const input: LotInput = {
      id: l.id,
      slug: item.slug,
      quantity: l.quantity,
      unit: l.unit,
      status: l.status,
      dateType: l.dateType,
      expiresOn: l.expiresOn,
      openedOn: l.openedOn,
      useWithinDaysAfterOpen: l.useWithinDaysAfterOpen,
      product: pr || kcal != null ? { packSize: pr?.packSize ?? null, packUnit: pr?.packUnit ?? null, kcalPerPack: kcal ?? null } : null,
      locationId: l.locationId,
      needsCheck: l.needsCheck,
    };
    // Sunucudaki `loadStockLots` ile aynı paket bilgisi
    out.push(withFoodPack(input, item, { product: pr ? [pr.brand, pr.name].filter(Boolean).join(" ") : null, receipt: receiptTextOf(l.note) }, kit.foodFacts));
  }
  return out;
}

/** Kit için: yalnızca özerklik hesabına giren kalemler (su, gıda, gaz, powerbank, pil). */
export function kitItems(entries: readonly { id: string; input: CatalogItemInput }[]): Record<string, CatalogItemInput> {
  const items: Record<string, CatalogItemInput> = {};
  for (const e of entries) if (autonomyItemKind(e.input)) items[e.id] = e.input;
  return items;
}
