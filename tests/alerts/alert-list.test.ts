/** Uyarılar sayfası: açık, bildirilmiş ve ertelenmiş uyarılar önem derecesine göre gruplu (SPEC §7.2). */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { alertLink, alertMessage } from "@/components/dashboard/alert-link";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { listAlertGroups } from "@/lib/services/alert-list";
import { createTestDb, makeHousehold, makeUser } from "../settings/db";

const NOW = new Date("2026-12-09T09:00:00Z");
let db: Db;
let client: PGlite;
let householdId: string;

beforeAll(async () => {
  ({ db, client } = await createTestDb());
  const u = await makeUser(db);
  householdId = (await makeHousehold(db, u)).id;
  const other = (await makeHousehold(db, await makeUser(db))).id;
  const base = { householdId, subjectType: "lot", threshold: "", payload: { message: "Mesaj" } };
  await db.insert(schema.alert).values([
    { ...base, rule: "EXPIRED", subjectId: "a", severity: "critical", state: "open", title: "Süresi geçti", lastSeenAt: new Date("2026-12-08T00:00:00Z") },
    { ...base, rule: "EXPIRED", subjectId: "b", severity: "critical", state: "notified", title: "Yeni", lastSeenAt: new Date("2026-12-09T00:00:00Z") },
    { ...base, rule: "EXPIRING", subjectId: "c", severity: "high", state: "snoozed", snoozeUntil: new Date("2026-12-16T09:00:00Z"), title: "Ertelendi" },
    { ...base, rule: "EXPIRING", subjectId: "d", severity: "high", state: "snoozed", snoozeUntil: new Date("2026-12-01T00:00:00Z"), title: "Erteleme bitti" },
    { ...base, rule: "CHECK_DUE", subjectId: "e", severity: "low", state: "acknowledged", title: "Görüldü" },
    { ...base, rule: "CHECK_DUE", subjectId: "f", severity: "low", state: "resolved", title: "Çözüldü" },
    { ...base, householdId: other, rule: "EXPIRED", subjectId: "g", severity: "critical", state: "open", title: "Başka hane" },
  ]);
}, 60_000);

afterAll(async () => {
  await client?.close();
});

describe("uyarılar sayfası", () => {
  it("önem sırasına göre gruplar; görülen ve çözülenler yok; başka hane yok", async () => {
    const r = await listAlertGroups(db, householdId, { now: NOW, timezone: "Europe/Istanbul" });
    expect(r.groups.map((g) => g.severity)).toEqual(["critical", "high"]);
    expect(r.groups[0].alerts.map((a) => a.title)).toEqual(["Yeni", "Süresi geçti"]);
    // Süresi dolmuş erteleme açık sayılır ve önce gelir; ertelenen bitiş tarihiyle
    const high = r.groups[1].alerts;
    expect(high.map((a) => [a.title, a.snoozedUntilIso])).toEqual([
      ["Erteleme bitti", null],
      ["Ertelendi", "2026-12-16"],
    ]);
    expect(r).toMatchObject({ activeCount: 3, snoozedCount: 1 });
  });

  it("bağlantı ve mesaj", () => {
    expect(alertLink({ subjectType: "lot", subjectId: "x", payload: {} })).toEqual({ href: "/envanter/x", label: "Lota git" });
    expect(alertLink({ subjectType: "target", subjectId: "p:s", payload: { planId: "p" } }).href).toBe("/plan?plan=p");
    expect(alertMessage({ payload: { message: "Merhaba" } })).toBe("Merhaba");
    expect(alertMessage({ payload: {} })).toBeNull();
  });
});
