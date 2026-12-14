/**
 * Yeni hane için "İlk adımlar" kartı (SPEC §5.13) ve aile tatbikatı (SPEC §5.14): adımların veriden çıkarılması,
 * kartın kapatılması, tatbikat hatırlatması ve kaydı.
 */
import type { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { alertLink } from "@/components/dashboard/alert-link";
import { addDays } from "@/lib/dates";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { clock, DRILL_INTERVAL_DAYS, drillSteps, formatDuration, missingFacts } from "@/lib/drill/steps";
import { emptyFamilyCard } from "@/lib/family-card/types";
import { drillOverview, drillsForExport, recordDrill } from "@/lib/services/drill";
import { addToList } from "@/lib/services/list";
import { createLot } from "@/lib/services/lots";
import { dismissSetup, getSetupState, markLabelsPrinted } from "@/lib/services/setup";
import { createImportTestDb } from "../import/db";
import { makeUser } from "../settings/db";
import { catalogId, onboard, TODAY } from "./helpers";

let db: Db;
let client: PGlite;

beforeAll(async () => {
  ({ db, client } = await createImportTestDb());
}, 60_000);

afterAll(async () => {
  await client?.close();
});

const done = async (householdId: string, userId: string) =>
  Object.fromEntries((await getSetupState(db, householdId, userId)).steps.map((s) => [s.id, s.done]));

describe("İlk adımlar", () => {
  it("yeni hanede hiçbir adım bitmemiş; adımlar veriden tamamlanır, hepsi bitince kart görünmez", async () => {
    const u = await makeUser(db);
    const id = await onboard(db, u.id);
    let state = await getSetupState(db, id, u.id);
    expect(state).toMatchObject({ doneCount: 0, visible: true });
    expect(state.steps.map((s) => s.id)).toEqual(["stok", "liste", "aile-karti", "etiket", "bildirim", "uye"]);

    await createLot(db, id, u.id, { catalogItemId: await catalogId(db, "icme-suyu"), quantity: 5, unit: "L" });
    await addToList(db, id, u.id, [{ catalogItemId: null, title: "Pil", quantity: 4, unit: "adet" }]);
    expect(await done(id, u.id)).toMatchObject({ stok: true, liste: true, "aile-karti": false });

    await db.insert(schema.familyCard).values({ householdId: id, meetingPoint: "Okul bahçesi" });
    await markLabelsPrinted(db, id);
    await db.insert(schema.pushSubscription).values({ userId: u.id, endpoint: `https://push.example/${id}`, p256dh: "k", auth: "a" });
    expect(await done(id, u.id)).toMatchObject({ "aile-karti": true, etiket: true, bildirim: true, uye: false });

    // Başka kullanıcının bildirim aboneliği bu kullanıcının adımını tamamlamaz
    const other = await makeUser(db);
    expect((await done(id, other.id)).bildirim).toBe(false);

    await db.insert(schema.invite).values({
      householdId: id,
      email: "davet@example.com",
      tokenHash: `t-${id}`,
      expiresAt: new Date(Date.now() + 86_400_000),
      invitedBy: u.id,
    });
    state = await getSetupState(db, id, u.id);
    expect(state).toMatchObject({ doneCount: 6, visible: false });
  });

  it("kapatılan kart görünmez; geri alınca döner. Etiket zamanı ilk yazdırmada kalır", async () => {
    const u = await makeUser(db);
    const id = await onboard(db, u.id);
    await dismissSetup(db, id);
    expect((await getSetupState(db, id, u.id)).visible).toBe(false);
    await dismissSetup(db, id, true);
    expect((await getSetupState(db, id, u.id)).visible).toBe(true);

    await markLabelsPrinted(db, id);
    const [first] = await db.select({ at: schema.household.labelsPrintedAt }).from(schema.household).where(eq(schema.household.id, id));
    await markLabelsPrinted(db, id);
    const [second] = await db.select({ at: schema.household.labelsPrintedAt }).from(schema.household).where(eq(schema.household.id, id));
    expect(second.at?.getTime()).toBe(first.at?.getTime());
  });
});

describe("Aile tatbikatı", () => {
  it("yeni hanede hatırlatma bir ay sonraya kurulur; kayıt hatırlatmayı 182 gün ileri alır ve açık uyarıyı çözer", async () => {
    const u = await makeUser(db);
    const id = await onboard(db, u.id);
    const drillCheck = async () =>
      (await db.select().from(schema.check).where(and(eq(schema.check.householdId, id), eq(schema.check.kind, "drill"))))[0];
    expect(await drillCheck()).toMatchObject({ intervalDays: DRILL_INTERVAL_DAYS, nextDueOn: addDays(TODAY, 30), lastDoneOn: null });
    expect((await drillOverview(db, id)).nextDueOn).toBe(addDays(TODAY, 30));

    const c = await drillCheck();
    const [a] = await db
      .insert(schema.alert)
      .values({
        householdId: id,
        rule: "CHECK_DUE",
        subjectType: "check",
        subjectId: c.id,
        threshold: c.nextDueOn!,
        severity: "medium",
        channel: "digest",
        title: "Bakım zamanı: Aile tatbikatı",
        payload: { kind: "drill" },
      })
      .returning();
    expect(alertLink(a)).toEqual({ href: "/tatbikat", label: "Tatbikatı başlat" });

    const doneOn = addDays(TODAY, 31);
    const next = await recordDrill(
      db,
      id,
      u.id,
      { durationSec: 312, steps: [{ id: "cok-kapan-tutun", sec: 31 }, { id: "yoklama", sec: 4, skipped: true }], participants: 3, note: " Vana zor açıldı. " },
      doneOn,
    );
    expect(next).toBe(addDays(doneOn, DRILL_INTERVAL_DAYS));
    expect(await drillCheck()).toMatchObject({ lastDoneOn: doneOn, nextDueOn: next });
    const [after] = await db.select().from(schema.alert).where(eq(schema.alert.id, a.id));
    expect(after.state).toBe("resolved");

    const overview = await drillOverview(db, id);
    expect(overview.history).toHaveLength(1);
    expect(overview.history[0]).toMatchObject({ doneOn, durationSec: 312, participants: 3, note: "Vana zor açıldı.", createdBy: u.id });
    expect(await drillsForExport(db, id)).toEqual([
      expect.objectContaining({ doneOn, scenario: "deprem", durationSec: 312, participants: 3, note: "Vana zor açıldı." }),
    ]);
  });

  it("geçersiz kayıt reddedilir; hatırlatması silinmiş hanede görev yeniden açılır", async () => {
    const u = await makeUser(db);
    const id = await onboard(db, u.id);
    await expect(recordDrill(db, id, u.id, { durationSec: 0, steps: [] }, TODAY)).rejects.toThrow();
    await expect(recordDrill(db, id, u.id, { durationSec: 60, steps: [], participants: 0 }, TODAY)).rejects.toThrow();
    await expect(recordDrill(db, id, u.id, { durationSec: 60, steps: [{ id: "bilinmeyen" as "yoklama", sec: 1 }] }, TODAY)).rejects.toThrow();
    expect((await drillOverview(db, id)).history).toHaveLength(0);

    await db.delete(schema.check).where(and(eq(schema.check.householdId, id), eq(schema.check.kind, "drill")));
    const next = await recordDrill(db, id, u.id, { durationSec: 60, steps: [] }, TODAY);
    expect((await drillOverview(db, id)).nextDueOn).toBe(next);
  });

  it("adımlar aile kartından dolar; eksik bilgiler listelenir", () => {
    const empty = drillSteps(emptyFamilyCard(), { bagLocations: [], hasBag: false });
    expect(empty.map((s) => s.id)).toEqual(["cok-kapan-tutun", "yoklama", "vanalar", "canta", "cikis", "bulusma", "haber"]);
    expect(empty[0].countdownSec).toBe(30);
    expect(missingFacts(empty).map((f) => f.label)).toEqual([
      "Doğalgaz vanası",
      "Su vanası",
      "Sigorta kutusu",
      "Çanta",
      "Buluşma noktası",
      "Toplanma alanı",
      "Bölge dışındaki kişi",
    ]);

    const full = drillSteps(
      {
        ...emptyFamilyCard(),
        gasValve: "Mutfak, ocağın arkası",
        waterValve: "Banyo",
        fuseBox: "Antre",
        meetingPoint: "Okul bahçesi",
        assemblyArea: "Merkez parkı",
        outOfAreaName: "Ayşe teyze",
        outOfAreaPhone: "0532 000 00 00",
      },
      { bagLocations: ["Antre dolabı"], hasBag: true },
    );
    expect(missingFacts(full)).toEqual([]);
    expect(full.find((s) => s.id === "haber")?.facts[0].value).toBe("Ayşe teyze · 0532 000 00 00");
    expect(full.find((s) => s.id === "canta")?.facts[0].value).toBe("Antre dolabı");
  });

  it("süre biçimleri", () => {
    expect(formatDuration(40)).toBe("40 sn");
    expect(formatDuration(75)).toBe("1 dk 15 sn");
    expect(formatDuration(120)).toBe("2 dk");
    expect(clock(75)).toBe("01:15");
    expect(clock(0)).toBe("00:00");
  });
});
