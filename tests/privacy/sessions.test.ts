/** Oturum listesi: kullanıcı aracısından cihaz etiketi, sıralama, bu cihaz, süresi dolanlar ve yetki. */
import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import { session } from "@/lib/db/schema";
import { describeUserAgent, listActiveSessions, sessionTokenFor, userAgentLabel } from "@/lib/services/sessions";
import { createTestDb, makeUser } from "../settings/db";

const UA = {
  iphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  ipad: "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
  androidChrome:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  samsung:
    "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
  androidTablet: "Mozilla/5.0 (Linux; Android 13; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  macSafari:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  winEdge:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  linuxFirefox: "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
  iosChrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
};

describe("describeUserAgent", () => {
  it.each([
    [UA.iphone, "Safari · iOS", "mobile"],
    [UA.ipad, "Safari · iPadOS", "tablet"],
    [UA.androidChrome, "Chrome · Android", "mobile"],
    [UA.samsung, "Samsung Internet · Android", "mobile"],
    [UA.androidTablet, "Chrome · Android", "tablet"],
    [UA.macSafari, "Safari · macOS", "desktop"],
    [UA.winEdge, "Edge · Windows", "desktop"],
    [UA.linuxFirefox, "Firefox · Linux", "desktop"],
    [UA.iosChrome, "Chrome · iOS", "mobile"],
  ])("%s", (ua, label, device) => {
    expect(userAgentLabel(ua)).toBe(label);
    expect(describeUserAgent(ua).device).toBe(device);
  });

  it("boş ya da tanınmayan", () => {
    expect(userAgentLabel(null)).toBe("Bilinmeyen cihaz");
    expect(userAgentLabel("curl/8.0")).toBe("Bilinmeyen cihaz");
    expect(describeUserAgent("")).toEqual({ browser: null, os: null, device: null });
  });
});

describe("listActiveSessions / sessionTokenFor", () => {
  let db: Db;
  let client: PGlite;
  beforeAll(async () => {
    ({ db, client } = await createTestDb());
  });
  afterAll(async () => {
    await client.close();
  });

  it("bu cihaz en üstte, diğerleri son etkinliğe göre; süresi dolan yok; belirteç yalnızca kendi oturumu için", async () => {
    const now = new Date("2026-12-09T10:00:00Z");
    const day = 86_400_000;
    const u = await makeUser(db);
    const other = await makeUser(db);
    const mk = (over: Partial<typeof session.$inferInsert>) => ({
      id: randomUUID(),
      token: randomUUID(),
      userId: u.id,
      expiresAt: new Date(now.getTime() + 10 * day),
      ...over,
    });
    const current = mk({ userAgent: UA.macSafari, updatedAt: new Date(now.getTime() - 3 * day) });
    const phone = mk({ userAgent: UA.iphone, updatedAt: new Date(now.getTime() - day) });
    const old = mk({ userAgent: UA.winEdge, updatedAt: new Date(now.getTime() - 2 * day) });
    const expired = mk({ expiresAt: new Date(now.getTime() - 1) });
    const foreign = mk({ userId: other.id });
    await db.insert(session).values([current, phone, old, expired, foreign]);

    const list = await listActiveSessions(db, u.id, current.id, now);
    expect(list.map((s) => [s.label, s.current])).toEqual([
      ["Safari · macOS", true],
      ["Safari · iOS", false],
      ["Edge · Windows", false],
    ]);
    expect(JSON.stringify(list)).not.toContain(current.token);

    expect(await sessionTokenFor(db, u.id, phone.id)).toBe(phone.token);
    expect(await sessionTokenFor(db, u.id, foreign.id)).toBeNull();
  });
});
