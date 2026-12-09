/**
 * Hava tahmini önbelleği (Open-Meteo): günlük iş, hanelerin yuvarlanmış koordinatları için günde bir kez tahmin
 * çeker ve `weather_cache` tablosuna yazar; uyarı değerlendirmesi buradan okur (tarayıcı ya da sayfa isteği
 * dış hizmete gitmez).
 *
 * - Konum: hanenin `lat/lon` değeri (Ayarlar → Hane'de il seçilince yazılır); yoksa `city` metninden il merkezi.
 * - Anahtar: (0,1°'ye yuvarlanmış enlem, boylam, çekildiği UTC günü). Aynı bölgedeki haneler tek istek paylaşır.
 * - Hatalar tolere edilir: çekilemeyen koordinat bir sonraki çalıştırmada yeniden denenir; uyarılar en fazla
 *   `MAX_FORECAST_AGE_DAYS` günlük önbelleği kullanır.
 * - 14 günden eski satırlar günlük temizlikte silinir (lib/services/purge.ts, RETENTION.weatherCacheDays).
 */
import { and, desc, eq, gte, isNotNull, or } from "drizzle-orm";
import { findProvince } from "@/data/provinces.tr";
import { addDays } from "@/lib/dates";
import type { Db } from "@/lib/db/client";
import { household, type WeatherDay, weatherCache } from "@/lib/db/schema";
import { safeErrorMessage } from "@/lib/observability";
import { type FetchForecastOptions, fetchForecast, isValidCoord, roundCoord } from "@/lib/weather/open-meteo";

/** Uyarılar bundan eski tahmini kullanmaz. */
export const MAX_FORECAST_AGE_DAYS = 2;
export const WEATHER_CONCURRENCY = 4;

export interface Coord {
  lat: number;
  lon: number;
}

/** UTC günü (önbellek anahtarı). */
export function weatherDayKey(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** Hanenin yaklaşık konumu (0,1°): kayıtlı koordinat, yoksa il adından il merkezi; ikisi de yoksa null. */
export function householdCoord(h: { lat: number | null; lon: number | null; city: string | null }): Coord | null {
  if (isValidCoord(h.lat, h.lon)) return { lat: roundCoord(h.lat!), lon: roundCoord(h.lon!) };
  const p = findProvince(h.city);
  return p ? { lat: roundCoord(p.lat), lon: roundCoord(p.lon) } : null;
}

const coordKey = (c: Coord) => `${c.lat.toFixed(1)},${c.lon.toFixed(1)}`;

/** Tüm hanelerin farklı (yuvarlanmış) koordinatları. */
export async function distinctHouseholdCoords(db: Db): Promise<Coord[]> {
  const rows = await db
    .select({ lat: household.lat, lon: household.lon, city: household.city })
    .from(household)
    .where(or(isNotNull(household.lat), isNotNull(household.city)));
  const out = new Map<string, Coord>();
  for (const r of rows) {
    const c = householdCoord(r);
    if (c) out.set(coordKey(c), c);
  }
  return [...out.values()];
}

export interface WeatherRefreshResult {
  coords: number;
  /** Bugün zaten önbellekte olan */
  cached: number;
  fetched: number;
  failed: number;
}

export interface WeatherRefreshOptions extends FetchForecastOptions {
  concurrency?: number;
  /** performance.now() ölçeğinde son an: sonrasında yeni istek başlatılmaz */
  deadline?: number;
}

/**
 * Bugün için önbellekte olmayan her koordinatın tahminini çeker. Günde birkaç kez çağrılabilir: yalnızca eksikler
 * (ilk çalıştırmada çekilemeyenler dahil) istenir.
 */
export async function refreshWeatherCache(db: Db, now: Date = new Date(), opts: WeatherRefreshOptions = {}): Promise<WeatherRefreshResult> {
  const day = weatherDayKey(now);
  const coords = await distinctHouseholdCoords(db);
  const have = new Set(
    (await db.select({ lat: weatherCache.lat, lon: weatherCache.lon }).from(weatherCache).where(eq(weatherCache.fetchedOn, day))).map(coordKey),
  );
  const todo = coords.filter((c) => !have.has(coordKey(c)));
  const result: WeatherRefreshResult = { coords: coords.length, cached: coords.length - todo.length, fetched: 0, failed: 0 };

  let next = 0;
  const worker = async () => {
    while (next < todo.length && (opts.deadline === undefined || performance.now() < opts.deadline)) {
      const c = todo[next++];
      try {
        const f = await fetchForecast(c.lat, c.lon, opts);
        await db
          .insert(weatherCache)
          .values({ lat: c.lat, lon: c.lon, fetchedOn: day, fetchedAt: now, timezone: f.timezone, days: f.days })
          .onConflictDoUpdate({
            target: [weatherCache.lat, weatherCache.lon, weatherCache.fetchedOn],
            set: { fetchedAt: now, timezone: f.timezone, days: f.days },
          });
        result.fetched++;
      } catch (err) {
        result.failed++;
        // Koordinat yaklaşık olsa da günlüğe yazılmaz: yalnızca hata türü.
        console.warn(`[weather] tahmin alınamadı: ${safeErrorMessage(err, 120)}`);
      }
    }
  };
  const n = Math.max(1, Math.min(opts.concurrency ?? WEATHER_CONCURRENCY, todo.length));
  await Promise.all(Array.from({ length: n }, worker));
  return result;
}

/**
 * Hanenin bugünden itibaren günlük tahmini: en yeni (en fazla `MAX_FORECAST_AGE_DAYS` günlük) önbellek satırından,
 * bugün ve sonrası. Konum ya da önbellek yoksa null.
 */
export async function getHouseholdForecast(
  db: Db,
  h: { lat: number | null; lon: number | null; city: string | null },
  today: string,
): Promise<{ days: WeatherDay[]; fetchedOn: string } | null> {
  const c = householdCoord(h);
  if (!c) return null;
  const [row] = await db
    .select({ days: weatherCache.days, fetchedOn: weatherCache.fetchedOn })
    .from(weatherCache)
    .where(and(eq(weatherCache.lat, c.lat), eq(weatherCache.lon, c.lon), gte(weatherCache.fetchedOn, addDays(today, -MAX_FORECAST_AGE_DAYS))))
    .orderBy(desc(weatherCache.fetchedOn))
    .limit(1);
  if (!row) return null;
  const days = (row.days ?? []).filter((d) => d.date >= today).sort((a, b) => (a.date < b.date ? -1 : 1));
  return days.length ? { days, fetchedOn: row.fetchedOn } : null;
}
