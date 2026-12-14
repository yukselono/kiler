/**
 * Deprem verisi (SPEC §5.18): önce AFAD'ın açık deprem servisi, ulaşılamazsa EMSC (Avrupa-Akdeniz Sismoloji
 * Merkezi, FDSN). İsteklerde kişisel veri yoktur: yalnızca zaman aralığı, bölge ve en küçük büyüklük gider.
 */
import { z } from "zod";
import type { QuakeEvent } from "./felt";

export const AFAD_URL = "https://servisnet.afad.gov.tr/apigateway/deprem/apiv2/event/filter";
export const EMSC_URL = "https://www.seismicportal.eu/fdsnws/event/1/query";
/** Türkiye ve çevresi */
export const QUAKE_BBOX = { minLat: 33, maxLat: 45, minLon: 23, maxLon: 48 } as const;
const TIMEOUT_MS = 10_000;
const MAX_EVENTS = 200;

/** "2026-12-13T04:35:18" (AFAD sorgusu UTC ister, saniyesiz bölgesiz) */
const afadTime = (d: Date) => d.toISOString().slice(0, 19);

const num = z.union([z.number(), z.string()]).transform((v, ctx) => {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) {
    ctx.addIssue({ code: "custom", message: "sayı değil" });
    return z.NEVER;
  }
  return n;
});

const afadEvent = z.object({
  eventID: z.union([z.string(), z.number()]).transform(String),
  latitude: num,
  longitude: num,
  depth: num.nullish(),
  magnitude: num,
  type: z.string().nullish(),
  location: z.string().nullish(),
  province: z.string().nullish(),
  /** UTC, bölgesiz: "2026-12-13T04:35:18" */
  date: z.string(),
});

const emscFeature = z.object({
  id: z.string(),
  properties: z.object({
    time: z.string(),
    lat: num,
    lon: num,
    depth: num.nullish(),
    mag: num,
    magtype: z.string().nullish(),
    flynn_region: z.string().nullish(),
  }),
});

function utc(s: string): Date | null {
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

const inBox = (lat: number, lon: number) =>
  lat >= QUAKE_BBOX.minLat && lat <= QUAKE_BBOX.maxLat && lon >= QUAKE_BBOX.minLon && lon <= QUAKE_BBOX.maxLon;

export interface QuakeQuery {
  since: Date;
  until: Date;
  minMag: number;
  fetchImpl?: typeof fetch;
}

async function getJson(url: string, fetchImpl: typeof fetch): Promise<unknown> {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: "application/json" }, cache: "no-store" });
  if (res.status === 204) return [];
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function fetchAfad(q: QuakeQuery): Promise<QuakeEvent[]> {
  const p = new URLSearchParams({
    start: afadTime(q.since),
    end: afadTime(q.until),
    minmag: String(q.minMag),
    minlat: String(QUAKE_BBOX.minLat),
    maxlat: String(QUAKE_BBOX.maxLat),
    minlon: String(QUAKE_BBOX.minLon),
    maxlon: String(QUAKE_BBOX.maxLon),
    orderby: "timedesc",
    limit: String(MAX_EVENTS),
  });
  const data = z.array(z.unknown()).parse(await getJson(`${AFAD_URL}?${p}`, q.fetchImpl ?? fetch));
  const out: QuakeEvent[] = [];
  for (const raw of data) {
    const r = afadEvent.safeParse(raw);
    if (!r.success) continue;
    const e = r.data;
    const at = utc(e.date);
    if (!at || !inBox(e.latitude, e.longitude)) continue;
    out.push({
      id: `afad:${e.eventID}`,
      source: "afad",
      occurredAt: at,
      lat: e.latitude,
      lon: e.longitude,
      depthKm: e.depth ?? null,
      magnitude: e.magnitude,
      magType: e.type ?? null,
      place: (e.location ?? "").trim(),
      province: e.province?.trim() || null,
    });
  }
  return out;
}

export async function fetchEmsc(q: QuakeQuery): Promise<QuakeEvent[]> {
  const p = new URLSearchParams({
    start: q.since.toISOString().slice(0, 19),
    end: q.until.toISOString().slice(0, 19),
    minmag: String(q.minMag),
    minlat: String(QUAKE_BBOX.minLat),
    maxlat: String(QUAKE_BBOX.maxLat),
    minlon: String(QUAKE_BBOX.minLon),
    maxlon: String(QUAKE_BBOX.maxLon),
    format: "json",
    limit: String(MAX_EVENTS),
  });
  const data = z.object({ features: z.array(z.unknown()) }).parse(await getJson(`${EMSC_URL}?${p}`, q.fetchImpl ?? fetch));
  const out: QuakeEvent[] = [];
  for (const raw of data.features) {
    const r = emscFeature.safeParse(raw);
    if (!r.success) continue;
    const { id, properties: e } = r.data;
    const at = utc(e.time);
    if (!at || !inBox(e.lat, e.lon)) continue;
    out.push({
      id: `emsc:${id}`,
      source: "emsc",
      occurredAt: at,
      lat: e.lat,
      lon: e.lon,
      depthKm: e.depth ?? null,
      magnitude: e.mag,
      magType: e.magtype ?? null,
      place: (e.flynn_region ?? "").trim(),
      province: null,
    });
  }
  return out;
}

/** AFAD, olmazsa EMSC. İkisi de olmazsa hata fırlatır. */
export async function fetchRecentQuakes(q: QuakeQuery): Promise<{ source: "afad" | "emsc"; events: QuakeEvent[] }> {
  try {
    return { source: "afad", events: await fetchAfad(q) };
  } catch (afadErr) {
    try {
      return { source: "emsc", events: await fetchEmsc(q) };
    } catch (emscErr) {
      throw new Error(`Deprem verisi alınamadı (AFAD: ${(afadErr as Error).message}; EMSC: ${(emscErr as Error).message})`);
    }
  }
}
