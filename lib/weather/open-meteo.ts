/**
 * Open-Meteo günlük tahmin istemcisi (anahtarsız, yalnızca sunucuda). https://open-meteo.com/en/docs
 *
 * Gizlilik: yalnızca 0,1°'ye (~10 km) yuvarlanmış koordinat gönderilir; hane, kişi ya da hesap bilgisi gitmez.
 * Tarayıcı Open-Meteo'ya bağlanmaz (CSP); istek günlük işte yapılır ve sonuç `weather_cache` tablosunda tutulur.
 */
import { z } from "zod";
import type { WeatherDay } from "@/lib/db/schema";

export const OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast";
export const FORECAST_DAYS = 7;
export const WEATHER_TIMEOUT_MS = 8000;
const USER_AGENT = "Kiler";

/** 0,1° yuvarlama (yaklaşık konum; önbellek anahtarı). */
export function roundCoord(v: number): number {
  return Math.round(v * 10) / 10;
}

export function isValidCoord(lat: number | null | undefined, lon: number | null | undefined): boolean {
  return (
    typeof lat === "number" && typeof lon === "number" && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
  );
}

export function forecastUrl(lat: number, lon: number): string {
  const q = new URLSearchParams({
    latitude: roundCoord(lat).toFixed(1),
    longitude: roundCoord(lon).toFixed(1),
    daily: "temperature_2m_min,temperature_2m_max,windspeed_10m_max,precipitation_sum",
    forecast_days: String(FORECAST_DAYS),
    timezone: "auto",
  });
  return `${OPEN_METEO_URL}?${q.toString()}`;
}

const num = z.number().finite().nullable();
const series = z.array(num.optional()).optional();
const responseSchema = z.object({
  timezone: z.string().max(64).optional(),
  daily: z.object({
    time: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(16),
    temperature_2m_min: series,
    temperature_2m_max: series,
    // Eski ve yeni ad (API ikisini de kabul eder; yanıtta istenen ad döner)
    windspeed_10m_max: series,
    wind_speed_10m_max: series,
    precipitation_sum: series,
  }),
});

export interface Forecast {
  timezone: string | null;
  days: WeatherDay[];
}

/** Yanıtı gün dizisine çevirir; şema dışı yanıt için hata fırlatır. */
export function parseForecast(json: unknown): Forecast {
  const data = responseSchema.parse(json);
  const d = data.daily;
  const wind = d.windspeed_10m_max ?? d.wind_speed_10m_max;
  const at = (arr: (number | null | undefined)[] | undefined, i: number) => arr?.[i] ?? null;
  return {
    timezone: data.timezone ?? null,
    days: d.time.map((date, i) => ({
      date,
      tMin: at(d.temperature_2m_min, i),
      tMax: at(d.temperature_2m_max, i),
      windMax: at(wind, i),
      precip: at(d.precipitation_sum, i),
    })),
  };
}

export interface FetchForecastOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/** Tek koordinat için 7 günlük tahmin. Ağ hatası, zaman aşımı, 2xx dışı yanıt ya da bozuk gövde → hata. */
export async function fetchForecast(lat: number, lon: number, opts: FetchForecastOptions = {}): Promise<Forecast> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const res = await fetchImpl(forecastUrl(lat, lon), {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(opts.timeoutMs ?? WEATHER_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Open-Meteo yanıtı ${res.status}`);
  return parseForecast(await res.json());
}
