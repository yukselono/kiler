/**
 * Hava tahmini uyarıları (Open-Meteo, günlük değerlendirme): bugün ve sonraki 2 gün.
 *
 * - FROST_FORECAST: en düşük sıcaklık ≤ 0 °C. Isıtılmayan / dış konumdaki (balkon, araç, garaj…) donmaya hassas
 *   ürünler (su kapları, cam kavanozlar) listelenir; ≤ −5 °C'de boru ve sayaç uyarısı eklenir.
 * - HEAT_FORECAST: en yüksek sıcaklık ≥ 33 °C. Sıcak ya da güneş alan konumdaki ısıya hassas ürünler, ilaçlar ve
 *   su listelenir (suyu döndürme, ilaç saklama).
 * - STORM_FORECAST: rüzgâr ≥ 60 km/sa ya da yağış ≥ 50 mm. Powerbank şarjı, fener/radyo, kesintiye hazırlık.
 *
 * Tekilleştirme: hane başına kural başına sabit eşik ("0C", "33C", "storm"). Koşul sürdükçe aynı uyarı açık kalır
 * (yük güncellenir), geçince çözülür, yeni bir dalgada yeniden açılır ve yeniden bildirilir.
 *
 * Gürültüyü azaltmak için don ve sıcak uyarısı yalnızca riskli ürün varsa (ya da çok soğuk / çok sıcaksa) anlık
 * ve yüksek önemlidir; aksi halde orta önemli olup yalnızca haftalık özette görünür. Fırtına her zaman anlıktır.
 */
import { addDays, formatDateTr, normalizeTr } from "@/lib/dates";
import { formatNumber } from "@/lib/i18n/tr";
import type {
  AlertCandidate,
  AlertLocation,
  AlertLot,
  AlertWeatherDay,
  WeatherDayRef,
  WeatherKind,
  WeatherPayload,
  WeatherRiskItem,
} from "@/lib/alerts/types";
import { cmp, hasSensitivity, lotRef, type RuleContext } from "./common";

/** Bugün dahil kaç gün */
export const WEATHER_WINDOW_DAYS = 3;
export const FROST_C = 0;
export const HARD_FROST_C = -5;
export const HEAT_C = 33;
export const EXTREME_HEAT_C = 38;
export const STORM_WIND_KMH = 60;
export const STORM_PRECIP_MM = 50;

/** Dış ortamla aynı sıcaklıkta sayılan konum adları (sadeleştirilmiş, kelime başı) */
const OUTDOOR_WORDS = /(^|[^a-z])(balkon|teras|arac|araba|bagaj|garaj|bahce|cati|dis|kulube|karavan)/;

function isOutdoorName(name: string | null | undefined): boolean {
  return !!name && OUTDOOR_WORDS.test(normalizeTr(name));
}

/** Isıtılmayan ya da adından dış ortamda olduğu anlaşılan konum. Konumu bilinmeyen lot sayılmaz. */
function isExposed(lot: AlertLot, ctx: RuleContext): boolean {
  const loc: AlertLocation | undefined = lot.locationId ? ctx.locationById.get(lot.locationId) : undefined;
  if (loc) return !loc.heated || isOutdoorName(loc.name);
  return isOutdoorName(lot.locationName);
}

function isSunny(lot: AlertLot, ctx: RuleContext): boolean {
  const loc = lot.locationId ? ctx.locationById.get(lot.locationId) : undefined;
  return !!loc?.sunlight;
}

const fmtC = (v: number) => `${formatNumber(Math.round(v), 0)} °C`;
const fmtN = (v: number) => formatNumber(Math.round(v), 0);

function windowDays(ctx: RuleContext): AlertWeatherDay[] {
  const end = addDays(ctx.today, WEATHER_WINDOW_DAYS);
  const seen = new Set<string>();
  return (ctx.state.weather?.days ?? [])
    .filter((d) => d && typeof d.date === "string" && d.date >= ctx.today && d.date < end)
    .sort((a, b) => cmp(a.date, b.date))
    .filter((d) => (seen.has(d.date) ? false : (seen.add(d.date), true)));
}

const dayRef = (d: AlertWeatherDay): WeatherDayRef => ({ ...d, dateText: formatDateTr(d.date) });

/** "11 Ara 2026 günü" · "11 Ara 2026 tarihinden itibaren 3 gün" */
function dayPhrase(days: WeatherDayRef[]): string {
  return days.length === 1 ? `${days[0].dateText} günü` : `${days[0].dateText} tarihinden itibaren ${days.length} gün`;
}

function sortItems(items: WeatherRiskItem[]): WeatherRiskItem[] {
  return items.sort(
    (a, b) =>
      (a.lot.locationName ?? "").localeCompare(b.lot.locationName ?? "", "tr") ||
      a.lot.name.localeCompare(b.lot.name, "tr") ||
      cmp(a.lot.lotId, b.lot.lotId),
  );
}

function candidate(
  rule: "FROST_FORECAST" | "HEAT_FORECAST" | "STORM_FORECAST",
  threshold: string,
  severe: boolean,
  title: string,
  message: string,
  payload: WeatherPayload,
): AlertCandidate {
  return {
    rule,
    subjectType: "household",
    subjectId: "household",
    threshold,
    severity: severe ? "high" : "medium",
    channel: severe ? "instant" : "digest",
    title,
    message,
    payload,
  };
}

function frost(ctx: RuleContext, all: AlertWeatherDay[]): AlertCandidate | null {
  const days = all.filter((d) => d.tMin != null && d.tMin <= FROST_C).map(dayRef);
  if (!days.length) return null;
  const min = Math.min(...days.map((d) => d.tMin!));
  const items = sortItems(
    ctx.activeLots
      .filter((l) => isExposed(l, ctx))
      .flatMap((l): WeatherRiskItem[] => {
        if (hasSensitivity(l, "glass_crack")) return [{ lot: lotRef(l, ctx), reason: "Cam kap donunca çatlayabilir." }];
        if (hasSensitivity(l, "freeze_damage") || l.category === "Su")
          return [{ lot: lotRef(l, ctx), reason: "Donunca bozulabilir ya da kabı patlayabilir." }];
        return [];
      }),
  );
  const hard = min <= HARD_FROST_C;
  const advice = [
    ...(items.length ? ["Su bidonlarını, cam kavanozları ve sıvıları ısıtılan bir yere alın ya da yalıtın."] : []),
    "Balkonda ya da araçta duran su, pil ve ilaçları içeri alın.",
    ...(hard ? ["Dış ortamdaki su borularını ve su sayacını yalıtın; çok soğuk gecelerde musluğu ince akıtın."] : []),
    "Isınma yedeğinizi (battaniye, uyku tulumu, yakıt) gözden geçirin.",
  ];
  const parts = [`${dayPhrase(days)} en düşük ${fmtC(min)} bekleniyor.`];
  if (items.length) parts.push(`Isıtılmayan ya da dış konumda donmaya hassas ${items.length} ürün var.`);
  parts.push(advice[0]);
  return candidate(
    "FROST_FORECAST",
    `${FROST_C}C`,
    items.length > 0 || hard,
    `Don bekleniyor (${days[0].dateText})`,
    parts.join(" "),
    payload("frost", ctx, days, min, null, items, advice),
  );
}

function heat(ctx: RuleContext, all: AlertWeatherDay[]): AlertCandidate | null {
  const days = all.filter((d) => d.tMax != null && d.tMax >= HEAT_C).map(dayRef);
  if (!days.length) return null;
  const max = Math.max(...days.map((d) => d.tMax!));
  const items = sortItems(
    ctx.activeLots
      .filter((l) => isExposed(l, ctx) || isSunny(l, ctx))
      .flatMap((l): WeatherRiskItem[] => {
        if (l.category === "Sağlık") return [{ lot: lotRef(l, ctx), reason: "İlaçlar çoğunlukla 25 °C altında saklanmalı." }];
        if (hasSensitivity(l, "heat_sensitive") || (l.maxStorageC != null && l.maxStorageC < max))
          return [{ lot: lotRef(l, ctx), reason: "Isıya hassas; serin ve gölge bir yere alın." }];
        if (l.category === "Su") return [{ lot: lotRef(l, ctx), reason: "Sıcakta bekleyen suyu önce tüketip yenileyin." }];
        return [];
      }),
  );
  const extreme = max >= EXTREME_HEAT_C;
  const advice = [
    "İlaçları, pilleri ve powerbank'leri serin, gölge bir yere alın.",
    "Güneşte ya da sıcakta bekleyen şişe suyu önce tüketip yenisiyle değiştirin.",
    "Araçta su, ilaç ya da powerbank bırakmayın.",
    "Sıcakta su ihtiyacı artar; günlük su payınızı artırın.",
  ];
  const parts = [`${dayPhrase(days)} en yüksek ${fmtC(max)} bekleniyor.`];
  if (items.length) parts.push(`Sıcak ya da güneş alan konumda ${items.length} hassas ürün var.`);
  parts.push(advice[0]);
  return candidate(
    "HEAT_FORECAST",
    `${HEAT_C}C`,
    items.length > 0 || extreme,
    `Aşırı sıcak bekleniyor (${days[0].dateText})`,
    parts.join(" "),
    payload("heat", ctx, days, max, null, items, advice),
  );
}

const STORM_ITEMS: Record<string, string> = {
  powerbank: "Tam şarj edin.",
  "arac-sarj-cihazi": "Araçta hazır tutun.",
  "kafa-lambasi": "Pilini ve çalıştığını kontrol edin.",
  "alan-lambasi": "Pilini ve çalıştığını kontrol edin.",
  radyo: "Pilini ve çalıştığını kontrol edin.",
};

function storm(ctx: RuleContext, all: AlertWeatherDay[]): AlertCandidate | null {
  const isWindy = (d: AlertWeatherDay) => d.windMax != null && d.windMax >= STORM_WIND_KMH;
  const isRainy = (d: AlertWeatherDay) => d.precip != null && d.precip >= STORM_PRECIP_MM;
  const days = all.filter((d) => isWindy(d) || isRainy(d)).map(dayRef);
  if (!days.length) return null;
  const windy = days.some(isWindy);
  const rainy = days.some(isRainy);
  const wind = Math.max(0, ...days.map((d) => d.windMax ?? 0));
  const rain = days.some((d) => d.precip != null) ? Math.max(...days.map((d) => d.precip ?? 0)) : null;
  const items = sortItems(
    ctx.activeLots.filter((l) => STORM_ITEMS[l.slug]).map((l) => ({ lot: lotRef(l, ctx), reason: STORM_ITEMS[l.slug] })),
  );
  const advice = [
    "Powerbank'leri ve telefonları tam şarj edin.",
    "Fener, pil ve radyoyu kontrol edin; elektrik ve su kesintisine hazırlanın (Kesinti modu).",
    ...(windy ? ["Balkondaki saksı ve eşyaları sabitleyin ya da içeri alın."] : []),
    ...(rainy ? ["Bodrum ve zemin kattaki stoğu yükseğe kaldırın; sel riskine karşı belgeleri su geçirmez poşete koyun."] : []),
  ];
  const what = windy && rainy ? "Fırtına ve kuvvetli yağış" : windy ? "Kuvvetli rüzgâr" : "Kuvvetli yağış";
  const values = [windy ? `rüzgâr ${fmtN(wind)} km/sa` : null, rainy && rain != null ? `yağış ${fmtN(rain)} mm` : null].filter(Boolean);
  const message = `${dayPhrase(days)} ${values.join(", ")} bekleniyor. ${advice[0]} ${advice[1]}`;
  return candidate(
    "STORM_FORECAST",
    "storm",
    true,
    `${what} bekleniyor (${days[0].dateText})`,
    message,
    payload("storm", ctx, days, wind, rain, items, advice),
  );
}

function payload(
  weather: WeatherKind,
  ctx: RuleContext,
  days: WeatherDayRef[],
  extreme: number,
  maxPrecip: number | null,
  items: WeatherRiskItem[],
  advice: string[],
): WeatherPayload {
  return {
    weather,
    place: ctx.state.weather?.place ?? null,
    days,
    firstDate: days[0].date,
    firstDateText: days[0].dateText,
    extreme,
    maxPrecip,
    items,
    advice,
  };
}

export function weatherRules(ctx: RuleContext): AlertCandidate[] {
  const days = windowDays(ctx);
  if (!days.length) return [];
  return [frost(ctx, days), heat(ctx, days), storm(ctx, days)].filter((c): c is AlertCandidate => c !== null);
}
