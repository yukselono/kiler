/** Deprem sonrası kontrol (SPEC §5.18): uzaklık, hissedilme eşikleri, metinler ve AFAD/EMSC okuma. */
import { describe, expect, it, vi } from "vitest";
import { evaluate } from "@/lib/alerts/evaluate";
import { missingQuakeFacts, quakeSteps } from "@/lib/quake/checklist";
import {
  distanceKm,
  formatKm,
  formatQuakeTime,
  isFeltNearby,
  quakePlace,
  quakeSeverity,
  quakeTitle,
  sameEvent,
} from "@/lib/quake/felt";
import { AFAD_URL, EMSC_URL, fetchAfad, fetchEmsc, fetchRecentQuakes } from "@/lib/quake/sources";
import { emptyFamilyCard } from "@/lib/family-card/types";
import { makeState } from "../alerts/helpers";

describe("uzaklık ve eşikler", () => {
  it("il merkezleri arası uzaklık (İstanbul–Ankara ≈ 350 km)", () => {
    expect(distanceKm(41.01, 28.98, 39.93, 32.86)).toBeGreaterThan(340);
    expect(distanceKm(41.01, 28.98, 39.93, 32.86)).toBeLessThan(360);
    expect(distanceKm(40, 30, 40, 30)).toBe(0);
  });

  it("büyüklük arttıkça hissedilme alanı genişler", () => {
    expect(isFeltNearby(4.5, 59)).toBe(true);
    expect(isFeltNearby(4.4, 10)).toBe(false);
    expect(isFeltNearby(4.9, 80)).toBe(false);
    expect(isFeltNearby(5.0, 119)).toBe(true);
    expect(isFeltNearby(5.0, 125)).toBe(false);
    expect(isFeltNearby(6.0, 240)).toBe(true);
    expect(isFeltNearby(6.9, 400)).toBe(false);
    expect(isFeltNearby(7.0, 440)).toBe(true);
  });

  it("120 km içinde M6+ kritik, diğerleri yüksek önem", () => {
    expect(quakeSeverity(6.1, 90)).toBe("critical");
    expect(quakeSeverity(6.1, 200)).toBe("high");
    expect(quakeSeverity(5.2, 30)).toBe("high");
  });

  it("metinler: başlık, uzaklık, yer ve yerel saat", () => {
    expect(quakeTitle(5.23, 47)).toBe("M5,2 deprem · 45 km");
    expect(formatKm(4)).toBe("10 km'den yakın");
    expect(quakePlace({ place: "Merkez", province: "Bolu" })).toBe("Merkez (Bolu)");
    expect(quakePlace({ place: "Sındırgı (Balıkesir)", province: "Balıkesir" })).toBe("Sındırgı (Balıkesir)");
    expect(quakePlace({ place: "", province: "Bolu" })).toBe("Bolu");
    expect(formatQuakeTime(new Date("2026-12-13T04:35:18Z"), "Europe/Istanbul")).toBe("13 Aralık 07:35");
  });

  it("aynı depremin iki kaynaktaki kaydı eşleşir", () => {
    const a = { occurredAt: new Date("2026-12-13T04:35:18Z"), lat: 40.7, lon: 31.6, magnitude: 5.1 };
    expect(sameEvent(a, { ...a, occurredAt: new Date("2026-12-13T04:35:40Z"), lat: 40.75, magnitude: 5.4 })).toBe(true);
    expect(sameEvent(a, { ...a, occurredAt: new Date("2026-12-13T04:40:00Z") })).toBe(false);
    expect(sameEvent(a, { ...a, lat: 38.4 })).toBe(false);
  });
});

describe("QUAKE_NEARBY kuralı", () => {
  it("durumdaki her yakın deprem için özet kanalında bir uyarı; 72 saat sonra durumda olmadığından çözülür", () => {
    const q = { id: "afad:1", source: "afad" as const, occurredAt: "2026-12-13T04:35:18.000Z", magnitude: 6.2, distanceKm: 48.4, depthKm: 7.1, place: "Merkez (Bolu)" };
    const [c] = evaluate(makeState({ quakes: [q] }), "2026-12-13").filter((x) => x.rule === "QUAKE_NEARBY");
    expect(c).toMatchObject({ subjectType: "quake", subjectId: "afad:1", threshold: "felt", severity: "critical", channel: "digest", title: "M6,2 deprem · 50 km" });
    expect(c.message).toContain("Merkez (Bolu), 13 Aralık 07:35");
    expect(c.message).toContain("derinlik 7 km");
    expect(c.payload).toMatchObject({ quakeId: "afad:1", distanceKm: 48 });
    expect(evaluate(makeState({ quakes: [] }), "2026-12-16").some((x) => x.rule === "QUAKE_NEARBY")).toBe(false);
  });
});

describe("kontrol listesi", () => {
  it("aile kartından doldurulur; eksikler listelenir", () => {
    const card = { ...emptyFamilyCard(), gasValve: "Mutfak, ocağın altı", outOfAreaName: "Ayşe teyze", outOfAreaPhone: "0532 000 00 00" };
    const steps = quakeSteps(card, ["Kiler"]);
    expect(steps.map((s) => s.id)).toEqual(["yaralanma", "gaz", "su-elektrik", "bina", "haber", "artci", "kesinti", "duyuru"]);
    expect(steps.find((s) => s.id === "gaz")!.facts[0].value).toBe("Mutfak, ocağın altı");
    expect(steps.find((s) => s.id === "bina")!.facts[0].value).toBe("Kiler");
    const out = steps.find((s) => s.id === "haber")!.facts[1];
    expect(out).toMatchObject({ value: "Ayşe teyze · 0532 000 00 00", phone: "0532 000 00 00" });
    expect(missingQuakeFacts(steps)).toEqual(["Su vanası", "Sigorta kutusu", "Toplanma alanı", "Buluşma noktası"]);
    expect(steps.find((s) => s.id === "kesinti")!.link?.href).toBe("/kesinti");
  });
});

/* ------------------------------------------------------------------ */

const afadRow = (over: Record<string, unknown> = {}) => ({
  rms: "0.5",
  eventID: "737085",
  location: "Merkez (Bolu)",
  latitude: "40.7350",
  longitude: "31.6080",
  depth: "7.04",
  type: "MW",
  magnitude: "5.2",
  country: "Türkiye",
  province: "Bolu",
  district: "Merkez",
  neighborhood: "",
  date: "2026-12-13T04:35:18",
  isEventUpdate: false,
  lastUpdateDate: null,
  ...over,
});

function jsonFetch(body: unknown, status = 200) {
  const urls: string[] = [];
  const fn = vi.fn(async (url: string | URL | Request) => {
    urls.push(String(url));
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  });
  return { fetchImpl: fn as unknown as typeof fetch, urls };
}

const range = { since: new Date("2026-12-12T05:00:00Z"), until: new Date("2026-12-13T05:00:00Z"), minMag: 4 };

describe("AFAD ve EMSC", () => {
  it("AFAD: dizgi sayılar ve UTC saat okunur; bozuk ve bölge dışı satırlar atlanır; istekte yalnızca aralık ve sınırlar var", async () => {
    const f = jsonFetch([afadRow(), afadRow({ eventID: "2", magnitude: "abc" }), afadRow({ eventID: "3", latitude: "60.1" }), { foo: 1 }]);
    const events = await fetchAfad({ ...range, fetchImpl: f.fetchImpl });
    expect(events).toEqual([
      {
        id: "afad:737085",
        source: "afad",
        occurredAt: new Date("2026-12-13T04:35:18Z"),
        lat: 40.735,
        lon: 31.608,
        depthKm: 7.04,
        magnitude: 5.2,
        magType: "MW",
        place: "Merkez (Bolu)",
        province: "Bolu",
      },
    ]);
    const url = new URL(f.urls[0]);
    expect(`${url.origin}${url.pathname}`).toBe(AFAD_URL);
    expect(url.searchParams.get("start")).toBe("2026-12-12T05:00:00");
    expect(url.searchParams.get("end")).toBe("2026-12-13T05:00:00");
    expect(url.searchParams.get("minmag")).toBe("4");
    expect([...url.searchParams.keys()].sort()).toEqual(["end", "limit", "maxlat", "maxlon", "minlat", "minlon", "minmag", "orderby", "start"]);
  });

  it("EMSC (FDSN GeoJSON) okunur", async () => {
    const f = jsonFetch({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          id: "20261213_0000042",
          properties: { time: "2026-12-13T04:35:20.1Z", lat: 40.7, lon: 31.6, depth: 10, mag: 5.1, magtype: "mw", flynn_region: "WESTERN TURKEY" },
        },
      ],
    });
    const [e] = await fetchEmsc({ ...range, fetchImpl: f.fetchImpl });
    expect(e).toMatchObject({ id: "emsc:20261213_0000042", source: "emsc", magnitude: 5.1, place: "WESTERN TURKEY", province: null });
    expect(e.occurredAt.toISOString()).toBe("2026-12-13T04:35:20.100Z");
    expect(f.urls[0].startsWith(EMSC_URL)).toBe(true);
  });

  it("AFAD'a ulaşılamazsa EMSC; ikisi de olmazsa hata", async () => {
    const fallback = vi.fn(async (url: string | URL | Request) =>
      String(url).startsWith(AFAD_URL) ? new Response("hata", { status: 503 }) : new Response(JSON.stringify({ features: [] }), { status: 200 }),
    );
    await expect(fetchRecentQuakes({ ...range, fetchImpl: fallback as unknown as typeof fetch })).resolves.toEqual({ source: "emsc", events: [] });
    const down = vi.fn(async () => new Response("hata", { status: 500 }));
    await expect(fetchRecentQuakes({ ...range, fetchImpl: down as unknown as typeof fetch })).rejects.toThrow(/AFAD: HTTP 500; EMSC: HTTP 500/);
  });
});
