/**
 * Hava tahmini (Open-Meteo): istemci, önbellek, günlük iş ve don uyarısı. fetch her zaman sahtedir.
 */
import type { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { findProvince, PROVINCES } from "@/data/provinces.tr";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import type { SendEmailResult } from "@/lib/email/send";
import { evaluateHousehold } from "@/lib/services/alerts";
import { runDaily } from "@/lib/services/cron";
import { getHouseholdForecast, householdCoord, refreshWeatherCache } from "@/lib/services/weather";
import { forecastUrl, parseForecast, roundCoord } from "@/lib/weather/open-meteo";
import { catalogId, NOW } from "../cron/helpers";
import { createImportTestDb, makeHouseholdFixture } from "../import/db";

vi.mock("@/lib/email/send", () => ({
  sendEmail: async (): Promise<SendEmailResult> => ({ ok: true, id: "re_1" }),
}));

let db: Db;
let client: PGlite;
beforeAll(async () => {
  ({ db, client } = await createImportTestDb());
});
afterAll(async () => {
  await client.close();
});
beforeEach(async () => {
  await db.delete(schema.weatherCache);
  await db.delete(schema.household);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});

function response(min: number[], max = [10, 11, 12, 13, 14, 15, 16]) {
  const time = Array.from({ length: 7 }, (_, i) => `2026-12-${String(9 + i).padStart(2, "0")}`);
  return {
    latitude: 39.9,
    longitude: 32.9,
    timezone: "Europe/Istanbul",
    daily_units: { temperature_2m_min: "°C" },
    daily: {
      time,
      temperature_2m_min: time.map((_, i) => min[i] ?? 3),
      temperature_2m_max: max,
      windspeed_10m_max: time.map(() => 15),
      precipitation_sum: time.map((_, i) => (i === 6 ? null : 0)),
    },
  };
}

function fakeFetch(handler: (url: URL) => Response | Promise<Response>) {
  const urls: URL[] = [];
  const inits: RequestInit[] = [];
  const fn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    urls.push(url);
    inits.push(init ?? {});
    return handler(url);
  });
  return { fetchImpl: fn as unknown as typeof fetch, urls, inits };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("iller", () => {
  it("81 il, benzersiz plaka ve makul koordinatlar", () => {
    expect(PROVINCES).toHaveLength(81);
    expect(new Set(PROVINCES.map((p) => p.code)).size).toBe(81);
    for (const p of PROVINCES) {
      expect(p.lat).toBeGreaterThan(35.5);
      expect(p.lat).toBeLessThan(42.2);
      expect(p.lon).toBeGreaterThan(25.5);
      expect(p.lon).toBeLessThan(45);
    }
  });

  it("serbest metinden il (büyük/küçük harf, ilçe, eski ad)", () => {
    expect(findProvince("Ankara / Çankaya")?.code).toBe(6);
    expect(findProvince("İSTANBUL")?.code).toBe(34);
    expect(findProvince("izmir")?.code).toBe(35);
    expect(findProvince("Şanlıurfa")?.code).toBe(63);
    expect(findProvince("Urfa")?.code).toBe(63);
    expect(findProvince("Afyon")?.code).toBe(3);
    expect(findProvince("Çankaya")).toBeNull();
    expect(findProvince("")).toBeNull();
  });
});

describe("Open-Meteo istemcisi", () => {
  it("yalnızca 0,1°'ye yuvarlanmış koordinat ve gerekli alanlar gönderilir", () => {
    const url = new URL(forecastUrl(39.9334, 32.8597));
    expect(url.origin + url.pathname).toBe("https://api.open-meteo.com/v1/forecast");
    expect(url.searchParams.get("latitude")).toBe("39.9");
    expect(url.searchParams.get("longitude")).toBe("32.9");
    expect(url.searchParams.get("daily")).toBe("temperature_2m_min,temperature_2m_max,windspeed_10m_max,precipitation_sum");
    expect(url.searchParams.get("forecast_days")).toBe("7");
    expect(url.searchParams.get("timezone")).toBe("auto");
    expect([...url.searchParams.keys()].sort()).toEqual(["daily", "forecast_days", "latitude", "longitude", "timezone"]);
    expect(roundCoord(-0.05)).toBe(-0);
    expect(roundCoord(41.0082)).toBe(41);
  });

  it("yanıt çözümlenir; eksik değerler null; bozuk yanıt hata", () => {
    const f = parseForecast(response([-2]));
    expect(f.timezone).toBe("Europe/Istanbul");
    expect(f.days).toHaveLength(7);
    expect(f.days[0]).toEqual({ date: "2026-12-09", tMin: -2, tMax: 10, windMax: 15, precip: 0 });
    expect(f.days[6].precip).toBeNull();
    // Yeni alan adı da kabul edilir
    const r = response([1]);
    const { windspeed_10m_max, ...rest } = r.daily;
    expect(parseForecast({ ...r, daily: { ...rest, wind_speed_10m_max: windspeed_10m_max } }).days[0].windMax).toBe(15);
    expect(() => parseForecast({ daily: { time: ["dün"] } })).toThrow();
    expect(() => parseForecast({ error: true, reason: "x" })).toThrow();
  });

  it("hanenin konumu: kayıtlı koordinat, yoksa il adından", () => {
    expect(householdCoord({ lat: 39.93, lon: 32.86, city: null })).toEqual({ lat: 39.9, lon: 32.9 });
    expect(householdCoord({ lat: null, lon: null, city: "İzmir" })).toEqual({ lat: 38.4, lon: 27.1 });
    expect(householdCoord({ lat: null, lon: null, city: "Bilinmeyen yer" })).toBeNull();
  });
});

describe("önbellek ve günlük iş", () => {
  async function households() {
    await db.insert(schema.household).values([
      { name: "A", city: "Ankara", lat: 39.93, lon: 32.86 },
      { name: "B", city: "Ankara / Çankaya", lat: null, lon: null }, // aynı yuvarlanmış koordinat
      { name: "C", city: "İzmir" },
      { name: "D", city: null },
    ]);
  }

  it("farklı her koordinat için günde bir istek; ikinci çalıştırma istek atmaz; User-Agent ve zaman aşımı", async () => {
    await households();
    const f = fakeFetch(() => json(response([-1])));
    const first = await refreshWeatherCache(db, NOW, { fetchImpl: f.fetchImpl });
    expect(first).toEqual({ coords: 2, cached: 0, fetched: 2, failed: 0 });
    expect(f.urls.map((u) => `${u.searchParams.get("latitude")},${u.searchParams.get("longitude")}`).sort()).toEqual(["38.4,27.1", "39.9,32.9"]);
    expect((f.inits[0].headers as Record<string, string>)["User-Agent"]).toBe("Kiler");
    expect(f.inits[0].signal).toBeInstanceOf(AbortSignal);

    const second = await refreshWeatherCache(db, new Date(NOW.getTime() + 6 * 3_600_000), { fetchImpl: f.fetchImpl });
    expect(second).toEqual({ coords: 2, cached: 2, fetched: 0, failed: 0 });
    expect(f.urls).toHaveLength(2);
  });

  it("hatalar tolere edilir ve sonraki çalıştırmada yeniden denenir", async () => {
    await households();
    let fail = true;
    const f = fakeFetch((u) => (fail && u.searchParams.get("latitude") === "38.4" ? json({ error: true }, 500) : json(response([2]))));
    expect(await refreshWeatherCache(db, NOW, { fetchImpl: f.fetchImpl })).toMatchObject({ fetched: 1, failed: 1 });
    const timeout = fakeFetch(() => {
      throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
    });
    expect(await refreshWeatherCache(db, NOW, { fetchImpl: timeout.fetchImpl })).toMatchObject({ cached: 1, fetched: 0, failed: 1 });
    fail = false;
    expect(await refreshWeatherCache(db, NOW, { fetchImpl: f.fetchImpl })).toMatchObject({ cached: 1, fetched: 1, failed: 0 });
  });

  it("hanenin tahmini: bugün ve sonrası; 2 günden eski önbellek kullanılmaz", async () => {
    const h = { lat: 39.9, lon: 32.9, city: "Ankara" };
    await db.insert(schema.weatherCache).values({ lat: 39.9, lon: 32.9, fetchedOn: "2026-12-08", days: parseForecast(response([0])).days });
    const f = await getHouseholdForecast(db, h, "2026-12-10");
    expect(f?.days[0].date).toBe("2026-12-10");
    expect(f?.days).toHaveLength(6);
    expect(await getHouseholdForecast(db, h, "2026-12-11")).toBeNull();
    expect(await getHouseholdForecast(db, { lat: null, lon: null, city: null }, "2026-12-10")).toBeNull();
  });

  it("günlük iş tahmini çeker ve don uyarısı açılır (balkondaki su)", async () => {
    const ctx = await makeHouseholdFixture(db);
    await db.update(schema.household).set({ city: "Ankara", lat: 39.93, lon: 32.86 }).where(eq(schema.household.id, ctx.householdId));
    const [balcony] = await db
      .insert(schema.location)
      .values({ householdId: ctx.householdId, name: "Balkon", heated: false, qrToken: crypto.randomUUID() })
      .returning();
    await db.insert(schema.lot).values({
      householdId: ctx.householdId,
      catalogItemId: await catalogId(db, "icme-suyu"),
      quantity: 20,
      unit: "L",
      dateType: "TETT",
      expiresOn: "2027-06-01",
      locationId: balcony.id,
      createdBy: ctx.userId,
      updatedBy: ctx.userId,
    });
    const f = fakeFetch(() => json(response([3, -4, -2])));
    const s = await runDaily(db, NOW, { purge: false, weather: { fetchImpl: f.fetchImpl } });
    expect(s.weather).toEqual({ coords: 1, cached: 0, fetched: 1, failed: 0 });
    const alerts = await db.select().from(schema.alert).where(eq(schema.alert.householdId, ctx.householdId));
    const frost = alerts.find((a) => a.rule === "FROST_FORECAST");
    expect(frost).toMatchObject({ severity: "high", channel: "instant", title: "Don bekleniyor (10 Ara 2026)" });
    expect((frost!.payload as { place: string }).place).toBe("Ankara");

    // Tahmin ısınınca uyarı çözülür
    await db.update(schema.weatherCache).set({ days: parseForecast(response([5, 5, 5])).days });
    await evaluateHousehold(db, ctx.householdId, { now: NOW, today: "2026-12-09" });
    const [after] = await db.select().from(schema.alert).where(eq(schema.alert.id, frost!.id));
    expect(after.state).toBe("resolved");
  });

  it("weather: false ile atlanır; hata günlük işi durdurmaz", async () => {
    await households();
    const off = await runDaily(db, NOW, { purge: false, weather: false });
    expect(off.weather).toBeNull();
    const broken = fakeFetch(() => json({ nope: 1 }));
    const s = await runDaily(db, NOW, { purge: false, weather: { fetchImpl: broken.fetchImpl } });
    expect(s.weather).toMatchObject({ failed: 2 });
    expect(s.errors).toEqual([]);
  });
});
