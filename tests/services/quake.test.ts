/**
 * Deprem sonrası kontrol (SPEC §5.18): zamanlanmış iş (saklama, uyarı, tek seferlik bildirim, temizlik), uyarının
 * 72 saat açık kalıp çözülmesi, "İyiyim / Yardım lazım" ve sayfa verisi.
 */
import type { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { DEFAULT_NOTIFY } from "@/lib/notify";
import { generateVapidKeys } from "@/lib/push/crypto";
import type { PushConfig } from "@/lib/push/send";
import type { QuakeEvent } from "@/lib/quake/felt";
import { evaluateHousehold } from "@/lib/services/alerts";
import { savePushSubscription } from "@/lib/services/push";
import { loadAlertQuakes, QuakeError, quakeCheckinsForExport, quakePageData, setQuakeCheckin, syncQuakes } from "@/lib/services/quake";
import { createImportTestDb } from "../import/db";
import { fakeFetch, makeDevice } from "../push/device";
import { addMember, makeHousehold, makeUser } from "../settings/db";
import { onboard } from "./helpers";

let db: Db;
let client: PGlite;
const config: PushConfig = { keys: generateVapidKeys(), subject: "mailto:yonetici@example.com" };

beforeAll(async () => {
  ({ db, client } = await createImportTestDb());
}, 60_000);
afterAll(async () => {
  await client?.close();
});

const HOUR = 3_600_000;
const NOW = new Date("2026-12-13T05:00:00Z");

function ev(id: string, over: Partial<QuakeEvent> = {}): QuakeEvent {
  return {
    id,
    source: "afad",
    occurredAt: new Date(NOW.getTime() - 25 * 60_000),
    lat: 40.9,
    lon: 31.9,
    depthKm: 7,
    magnitude: 5.2,
    magType: "MW",
    place: "Merkez",
    province: "Bolu",
    ...over,
  };
}

const quakeAlerts = (householdId: string) =>
  db
    .select()
    .from(schema.alert)
    .where(and(eq(schema.alert.householdId, householdId), eq(schema.alert.rule, "QUAKE_NEARBY")));

const quakeAlert = async (householdId: string, quakeId: string) => (await quakeAlerts(householdId)).find((a) => a.subjectId === quakeId);

/** Bolu'da (il adından) bir hane: sahip (cihazlı, bildirim açık), deprem bildirimini kapatmış üye (cihazlı), cihazsız üye. */
async function boluHousehold() {
  const owner = await makeUser(db, { name: "Ayşe" });
  const quiet = await makeUser(db, { name: "Mehmet" });
  const noDevice = await makeUser(db);
  const hh = await makeHousehold(db, owner, { name: "Bolu evi", city: "Bolu" });
  await addMember(db, hh.id, quiet.id, "editor");
  await addMember(db, hh.id, noDevice.id, "viewer");
  await db
    .update(schema.membership)
    .set({ notify: { ...DEFAULT_NOTIFY, quake: false } })
    .where(and(eq(schema.membership.householdId, hh.id), eq(schema.membership.userId, quiet.id)));
  const ownerDevice = makeDevice(1);
  const quietDevice = makeDevice(2);
  await savePushSubscription(db, owner.id, null, ownerDevice, "Chrome · Android");
  await savePushSubscription(db, quiet.id, null, quietDevice, "Safari · iPhone");
  return { hh, owner, quiet, noDevice, ownerDevice, quietDevice };
}

describe("syncQuakes", () => {
  it("yakındaki depreme uyarı açar ve isteyenlere bir kez bildirir; uzak, eski ve kopya depremleri ayırır", async () => {
    const { hh, ownerDevice } = await boluHousehold();
    const events = [
      ev("afad:1"),
      // İzmir açıkları: Bolu'ya uzak (≈ 450 km), M4,6 hissedilmez
      ev("afad:2", { lat: 38.4, lon: 27.1, magnitude: 4.6, place: "Seferihisar", province: "İzmir" }),
      // 5 saat önce: uyarı açılır, bildirim gitmez
      ev("afad:3", { occurredAt: new Date(NOW.getTime() - 5 * HOUR), lat: 40.75, lon: 31.65, magnitude: 5.0 }),
      // afad:1'in EMSC kopyası: atlanır
      ev("emsc:x", { source: "emsc", occurredAt: new Date(NOW.getTime() - 25 * 60_000 + 20_000), lat: 40.85, lon: 31.85, magnitude: 5.4, place: "WESTERN TURKEY", province: null }),
    ];
    const f = fakeFetch(201);
    const r = await syncQuakes(db, { now: NOW, events, pushConfig: config, pushFetch: f.fetchImpl });
    expect(r).toMatchObject({ fetched: 4, stored: 3 });
    expect(await db.select().from(schema.quake).where(eq(schema.quake.id, "emsc:x"))).toEqual([]);

    const alerts = await quakeAlerts(hh.id);
    expect(alerts.map((a) => a.subjectId).sort()).toEqual(["afad:1", "afad:3"]);
    expect(alerts.every((a) => a.channel === "digest" && a.state === "open" && a.subjectType === "quake")).toBe(true);

    // Yalnızca sahibe (deprem bildirimi kapalı üye ve cihazsız üye almaz), yalnızca yeni deprem için
    expect(f.calls).toHaveLength(1);
    expect((f.calls[0].init.headers as Record<string, string>).Urgency).toBe("high");
    const payload = ownerDevice.decrypt(f.calls[0].init.body as Uint8Array) as Record<string, unknown>;
    expect(payload.title).toMatch(/^Deprem: M5,2 deprem · \d+ km$/);
    expect(payload.body).toContain("Merkez (Bolu), 13 Aralık 07:35");
    expect(payload).toMatchObject({ url: "/deprem?d=afad%3A1", tag: "kiler-deprem-afad:1", badge: 2 });

    // İkinci çalıştırma: yeni uyarı ve bildirim yok (kurum büyüklüğü düzeltirse kayıt güncellenir)
    const f2 = fakeFetch(201);
    await syncQuakes(db, { now: new Date(NOW.getTime() + 15 * 60_000), events: [ev("afad:1", { magnitude: 5.3 })], pushConfig: config, pushFetch: f2.fetchImpl });
    expect(f2.calls).toHaveLength(0);
    expect(await quakeAlerts(hh.id)).toHaveLength(2);
    const [stored] = await db.select().from(schema.quake).where(eq(schema.quake.id, "afad:1"));
    expect(stored.magnitude).toBe(5.3);
  });

  it("konumu olmayan haneye uyarı açılmaz; 30 günden eski depremler silinir", async () => {
    const u = await makeUser(db);
    const hh = await makeHousehold(db, u, { name: "Konumsuz" });
    await db.insert(schema.quake).values({ id: "afad:eski", source: "afad", occurredAt: new Date(NOW.getTime() - 31 * 24 * HOUR), lat: 40.7, lon: 31.6, magnitude: 5.5 });
    const r = await syncQuakes(db, { now: NOW, events: [], pushConfig: null });
    expect(r.purged).toBeGreaterThanOrEqual(1);
    expect(await db.select().from(schema.quake).where(eq(schema.quake.id, "afad:eski"))).toEqual([]);
    expect(await quakeAlerts(hh.id)).toEqual([]);
    expect(await loadAlertQuakes(db, hh, NOW)).toEqual([]);
    expect((await quakePageData(db, hh, null, NOW)).located).toBe(false);
  });

  it("günlük değerlendirme uyarıyı 72 saat açık tutar, sonra çözer", async () => {
    const u = await makeUser(db);
    const id = await onboard(db, u.id, { city: "Bolu" });
    await syncQuakes(db, { now: NOW, events: [ev("afad:10", { occurredAt: new Date(NOW.getTime() - HOUR) })], pushConfig: null });
    const created = (await quakeAlert(id, "afad:10"))!;
    expect(created).toMatchObject({ state: "open", channel: "digest" });

    await evaluateHousehold(db, id, { now: new Date(NOW.getTime() + 2 * HOUR) });
    expect(await quakeAlert(id, "afad:10")).toMatchObject({ id: created.id, state: "open", title: created.title, payload: created.payload });

    await evaluateHousehold(db, id, { now: new Date(NOW.getTime() + 72 * HOUR) });
    expect((await quakeAlert(id, "afad:10"))!.state).toBe("resolved");
  });
});

describe("İyiyim / Yardım lazım", () => {
  it("durum değişince diğer üyelere bildirilir (deprem bildirimi kapalı olana da); aynı durum yeniden bildirilmez", async () => {
    const { hh, owner, quiet, noDevice, quietDevice } = await boluHousehold();
    await syncQuakes(db, { now: NOW, events: [ev("afad:20", { lat: 40.8, lon: 31.7, occurredAt: new Date(NOW.getTime() - 5 * 60_000) })], pushConfig: null });

    const f = fakeFetch(201);
    const opts = { now: NOW, pushConfig: config, pushFetch: f.fetchImpl };
    expect(await setQuakeCheckin(db, hh.id, owner.id, "afad:20", "safe", opts)).toEqual({ changed: true, notified: 1 });
    const p = quietDevice.decrypt(f.calls[0].init.body as Uint8Array) as Record<string, unknown>;
    expect(p).toMatchObject({ title: "Ayşe: İyiyim", url: "/deprem?d=afad%3A20" });
    expect((f.calls[0].init.headers as Record<string, string>).Urgency).toBe("normal");

    expect(await setQuakeCheckin(db, hh.id, owner.id, "afad:20", "safe", opts)).toEqual({ changed: false, notified: 0 });
    expect(f.calls).toHaveLength(1);
    await setQuakeCheckin(db, hh.id, owner.id, "afad:20", "help", opts);
    expect(f.calls).toHaveLength(2);
    expect((f.calls[1].init.headers as Record<string, string>).Urgency).toBe("high");

    const page = await quakePageData(db, hh, null, new Date(NOW.getTime() + HOUR));
    expect(page).toMatchObject({ located: true, activeRecent: true });
    expect(page.active?.id).toBe("afad:20");
    expect(page.members.map((m) => [m.userId, m.status])).toEqual(
      expect.arrayContaining([
        [owner.id, "help"],
        [quiet.id, null],
        [noDevice.id, null],
      ]),
    );
    expect(page.recent.some((q) => q.id === "afad:20" && q.felt)).toBe(true);

    const exported = await quakeCheckinsForExport(db, owner.id);
    expect(exported).toEqual([expect.objectContaining({ householdId: hh.id, quakeId: "afad:20", status: "help" })]);

    await expect(setQuakeCheckin(db, hh.id, owner.id, "afad:yok", "safe", opts)).rejects.toBeInstanceOf(QuakeError);
  });
});
