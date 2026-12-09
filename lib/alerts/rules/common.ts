/**
 * Kurallar için ortak bağlam ve yardımcılar (saf).
 */
import { addDays, formatLotDate, isValidIso } from "@/lib/dates";
import { DEFAULT_PARAMS, type Params } from "@/lib/engine/params";
import type { LotStatus } from "@/lib/engine/types";
import { dateTypeLabel, formatQuantity } from "@/lib/i18n/tr";
import { DEFAULT_SEASON, type SeasonSettings } from "@/lib/season/calendar";
import type { AlertLocation, AlertLot, AlertLotRef, AlertState } from "@/lib/alerts/types";

export type AlertParams = Params["alerts"];

export interface RuleContext {
  state: AlertState;
  /** YYYY-MM-DD (hane saat diliminde bugün) */
  today: string;
  /** Varsayılanlarla birleştirilmiş uyarı katsayıları */
  alerts: AlertParams;
  /** Geçerli MM-DD değerleriyle mevsim ayarları */
  season: SeasonSettings;
  /** active | opened | in_bag lotlar, kimliğe göre sıralı */
  activeLots: AlertLot[];
  /** Tüm lotlar (durumdan bağımsız) */
  lotById: Map<string, AlertLot>;
  locationById: Map<string, AlertLocation>;
}

export const ACTIVE_LOT_STATUSES: ReadonlySet<LotStatus> = new Set<LotStatus>(["active", "opened", "in_bag"]);

export function isActiveLot(lot: Pick<AlertLot, "status">): boolean {
  return ACTIVE_LOT_STATUSES.has(lot.status);
}

/** Kod noktası karşılaştırması (yerel ayardan bağımsız, kimlikler için). */
export function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Görünen adlar için Türkçe sıralama, eşitlikte kimlik. */
export function cmpName(a: { name: string; id?: string }, b: { name: string; id?: string }): number {
  return a.name.localeCompare(b.name, "tr") || cmp(a.id ?? "", b.id ?? "");
}

const MMDD = /^(\d{2})-(\d{2})$/;

function validMmdd(v: string | null | undefined, fallback: string): string {
  const m = v ? MMDD.exec(v) : null;
  if (!m) return fallback;
  const month = Number(m[1]);
  const day = Number(m[2]);
  return month >= 1 && month <= 12 && day >= 1 && day <= 31 ? v! : fallback;
}

/** Varsayılan uyarı katsayıları + verilen değerler (undefined / null olanlar varsayılanı ezmez). */
export function alertParams(params: Partial<Params> | null | undefined): AlertParams {
  const out: Record<string, unknown> = { ...DEFAULT_PARAMS.alerts };
  for (const [key, value] of Object.entries(params?.alerts ?? {})) if (value != null) out[key] = value;
  return out as AlertParams;
}

export function buildRuleContext(state: AlertState, today: string): RuleContext {
  const alerts = alertParams(state.params);
  const season: SeasonSettings = {
    seasonWinterStart: validMmdd(state.household?.seasonWinterStart, DEFAULT_SEASON.seasonWinterStart),
    seasonSummerStart: validMmdd(state.household?.seasonSummerStart, DEFAULT_SEASON.seasonSummerStart),
  };
  const lots = [...(state.lots ?? [])].sort((a, b) => cmp(a.id, b.id));
  return {
    state,
    today,
    alerts,
    season,
    activeLots: lots.filter(isActiveLot),
    lotById: new Map(lots.map((l) => [l.id, l])),
    locationById: new Map((state.locations ?? []).map((l) => [l.id, l])),
  };
}

/** Geçerli bir 'YYYY-MM-DD' ise kendisi, değilse null. */
export function validDate(iso: string | null | undefined): string | null {
  return isValidIso(iso) ? iso : null;
}

export interface EffectiveExpiry {
  date: string;
  source: "label" | "opened";
}

/**
 * Etkin son gün: etiket tarihi; lot açıldıysa (`status = opened`, açılış günü ve "açıldıktan sonra X gün" girilmişse)
 * min(etiket tarihi, açılış + X gün). Tarih yoksa null.
 */
export function effectiveExpiry(lot: AlertLot): EffectiveExpiry | null {
  const label = validDate(lot.expiresOn);
  let result: EffectiveExpiry | null = label ? { date: label, source: "label" } : null;
  const opened = validDate(lot.openedOn);
  const within = lot.useWithinDaysAfterOpen;
  if (lot.status === "opened" && opened && within != null && Number.isFinite(within) && within >= 0) {
    const limit = addDays(opened, Math.floor(within));
    if (!result || limit < result.date) result = { date: limit, source: "opened" };
  }
  return result;
}

/** "TETT 23 Ara 2026" · "SKT Ağu 2027" · "Kontrol 1 Oca 2027" · "Tarih yok" (türü "yok" ise yalnızca tarih) */
export function lotDateText(lot: Pick<AlertLot, "expiresOn" | "datePrecision" | "dateType">): string {
  const date = validDate(lot.expiresOn);
  if (!date) return formatLotDate(null);
  const text = formatLotDate(date, lot.datePrecision ?? "day");
  return lot.dateType === "none" ? text : `${dateTypeLabel[lot.dateType]} ${text}`;
}

export function locationNameOf(lot: AlertLot, ctx: RuleContext): string | null {
  const loc = lot.locationId ? ctx.locationById.get(lot.locationId) : undefined;
  return loc?.name ?? lot.locationName ?? null;
}

export function lotRef(lot: AlertLot, ctx: RuleContext): AlertLotRef {
  const quantityText = formatQuantity(lot.quantity, lot.unit);
  const dateText = lotDateText(lot);
  const locationName = locationNameOf(lot, ctx);
  return {
    lotId: lot.id,
    slug: lot.slug,
    name: lot.name,
    category: lot.category,
    quantity: lot.quantity,
    unit: lot.unit,
    quantityText,
    status: lot.status,
    dateType: lot.dateType,
    expiresOn: validDate(lot.expiresOn),
    datePrecision: lot.datePrecision ?? null,
    dateText,
    locationId: lot.locationId ?? null,
    locationName,
    line: [lot.name, quantityText, dateText, locationName].filter(Boolean).join(" — "),
  };
}

export function hasSensitivity(lot: Pick<AlertLot, "sensitivities">, s: string): boolean {
  return (lot.sensitivities ?? []).includes(s);
}
