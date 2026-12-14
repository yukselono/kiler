/**
 * Deprem sonrası kontrol (SPEC §5.18): hanenin il merkezine uzaklık ve "hissedilmiş olabilir" eşikleri. Saf
 * modül (testler, uyarı kuralı ve zamanlanmış iş ortak kullanır).
 *
 * Eşikler kabaca hanede açıkça hissedilecek sarsıntıya göre seçildi (büyüklük arttıkça hissedilme alanı genişler).
 * Konum il merkezidir; büyük illerde ilçeye göre birkaç on km sapabilir.
 */
import { MONTHS_LONG_TR, todayInTz } from "@/lib/dates";
import { formatNumber } from "@/lib/i18n/tr";

export const FELT_RULES: readonly { maxKm: number; minMag: number }[] = [
  { maxKm: 60, minMag: 4.5 },
  { maxKm: 120, minMag: 5.0 },
  { maxKm: 250, minMag: 6.0 },
  { maxKm: 450, minMag: 7.0 },
];
/** Bildirim ve uyarı için en küçük büyüklük */
export const QUAKE_MIN_MAG = Math.min(...FELT_RULES.map((r) => r.minMag));
/** Deprem bu kadar saat "etkin" sayılır: pano şeridi, uyarı, durum bildirimleri */
export const QUAKE_ACTIVE_HOURS = 72;
/** Bundan eski deprem için anlık bildirim gönderilmez (iş gecikmişse), yalnızca uyarı açılır */
export const QUAKE_PUSH_MAX_AGE_HOURS = 3;
/** Sayfadaki "son depremler" listesi */
export const QUAKE_LIST_DAYS = 7;
export const QUAKE_LIST_KM = 300;
/** Saklanan depremlerin en küçük büyüklüğü (zamanlanmış iş bunu çeker) */
export const QUAKE_FETCH_MIN_MAG = 4.0;

export interface QuakeEvent {
  /** "afad:737085" · "emsc:20261211_0000042" */
  id: string;
  source: "afad" | "emsc";
  occurredAt: Date;
  lat: number;
  lon: number;
  depthKm: number | null;
  magnitude: number;
  magType: string | null;
  /** "Merkez (Bolu)" · "WESTERN TURKEY" */
  place: string;
  province: string | null;
}

/** Büyük daire uzaklığı (km). */
export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function isFeltNearby(magnitude: number, km: number): boolean {
  return FELT_RULES.some((r) => km <= r.maxKm && magnitude >= r.minMag);
}

/** M6+ ve 120 km içi: kritik; diğerleri yüksek önem. */
export function quakeSeverity(magnitude: number, km: number): "critical" | "high" {
  return magnitude >= 6 && km <= 120 ? "critical" : "high";
}

export const formatMagnitude = (m: number) => formatNumber(Math.round(m * 10) / 10, 1);
export const formatKm = (km: number) => (km < 10 ? "10 km'den yakın" : `${formatNumber(Math.round(km / 5) * 5, 0)} km`);

/** "Merkez (Bolu)" ya da "Bolu" ya da EMSC bölge adı */
export function quakePlace(q: Pick<QuakeEvent, "place" | "province">): string {
  const place = q.place.trim();
  if (place && q.province && !place.toLocaleLowerCase("tr").includes(q.province.toLocaleLowerCase("tr"))) return `${place} (${q.province})`;
  return place || q.province || "Bilinmeyen yer";
}

/** "M5,2 deprem · 45 km" */
export function quakeTitle(magnitude: number, km: number): string {
  return `M${formatMagnitude(magnitude)} deprem · ${formatKm(km)}`;
}

/** Aynı depremin farklı kaynaktaki kaydı mı (1 dk, 60 km, 0,6 büyüklük içinde)? */
export function sameEvent(a: Pick<QuakeEvent, "occurredAt" | "lat" | "lon" | "magnitude">, b: Pick<QuakeEvent, "occurredAt" | "lat" | "lon" | "magnitude">): boolean {
  return (
    Math.abs(a.occurredAt.getTime() - b.occurredAt.getTime()) <= 60_000 &&
    distanceKm(a.lat, a.lon, b.lat, b.lon) <= 60 &&
    Math.abs(a.magnitude - b.magnitude) <= 0.6
  );
}

/** "13 Aralık 07:35" (hanenin saat diliminde) */
export function formatQuakeTime(at: Date, tz: string): string {
  const day = todayInTz(tz, at);
  const [, m, d] = day.split("-").map(Number);
  const hm = at.toLocaleTimeString("tr-TR", { timeZone: tz, hour: "2-digit", minute: "2-digit" });
  return `${d} ${MONTHS_LONG_TR[m - 1]} ${hm}`;
}
