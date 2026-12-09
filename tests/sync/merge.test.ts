import { describe, expect, it } from "vitest";
import {
  applyLotPatch,
  canCoalesce,
  clampMutationTime,
  coalesceUpdates,
  filterConflicts,
  lotFromCreate,
  rebaseLot,
  shouldAcceptServerLot,
  sinceWithSkew,
} from "@/lib/sync/merge";
import type { SyncLot, SyncMutation } from "@/lib/sync/protocol";

const LOT = "0b6f4c4e-3f6a-4a39-9a43-6a8f2d5e1c01";
const ITEM = "5d1c2b3a-1111-4c2d-8e9f-0a1b2c3d4e5f";
const T0 = "2026-12-09T10:00:00.000Z";

function lot(over: Partial<SyncLot> = {}): SyncLot {
  return {
    id: LOT,
    catalogItemId: ITEM,
    productId: null,
    locationId: null,
    quantity: 4,
    unit: "adet",
    dateType: "TETT",
    expiresOn: null,
    datePrecision: null,
    status: "active",
    openedOn: null,
    useWithinDaysAfterOpen: null,
    acquiredOn: null,
    note: null,
    needsCheck: false,
    lastVerifiedAt: null,
    createdAt: T0,
    updatedAt: T0,
    version: 3,
    ...over,
  };
}

let n = 0;
function upd(patch: Record<string, unknown>, at = T0, extra: Partial<Extract<SyncMutation, { op: "update" }>> = {}): SyncMutation {
  n += 1;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    entity: "lot",
    op: "update",
    lotId: LOT,
    patch,
    baseVersion: 3,
    at,
    ...extra,
  } as SyncMutation;
}

describe("applyLotPatch", () => {
  it("mutlak değerleri yazar, sürüme dokunmaz, doğrulama zamanını ayarlar", () => {
    const next = applyLotPatch(lot(), { quantity: 2 }, "2026-12-09T11:00:00.000Z", "2026-12-09");
    expect(next.quantity).toBe(2);
    expect(next.version).toBe(3);
    expect(next.updatedAt).toBe(T0);
    expect(next.lastVerifiedAt).toBe("2026-12-09T11:00:00.000Z");
  });

  it("tarih silinince hassasiyet de silinir; hassasiyetsiz tarih eskisini ya da 'day' alır", () => {
    const dated = lot({ expiresOn: "2027-08-31", datePrecision: "month" });
    expect(applyLotPatch(dated, { expiresOn: null }, T0, "2026-12-09").datePrecision).toBeNull();
    expect(applyLotPatch(dated, { expiresOn: "2028-01-31" }, T0, "2026-12-09").datePrecision).toBe("month");
    expect(applyLotPatch(lot(), { expiresOn: "2028-01-15" }, T0, "2026-12-09").datePrecision).toBe("day");
    expect(applyLotPatch(lot(), { expiresOn: "2028-01-31", datePrecision: "month" }, T0, "2026-12-09").datePrecision).toBe("month");
  });

  it("açıldı durumuna geçen lot bugünün açılış tarihini alır", () => {
    expect(applyLotPatch(lot(), { status: "opened" }, T0, "2026-12-09").openedOn).toBe("2026-12-09");
    expect(applyLotPatch(lot({ openedOn: "2026-12-01" }), { status: "opened" }, T0, "2026-12-09").openedOn).toBe("2026-12-01");
  });

  it("boş yama yalnızca doğrulama zamanını değiştirir", () => {
    const before = lot();
    const after = applyLotPatch(before, {}, "2026-12-09T12:00:00.000Z", "2026-12-09");
    expect({ ...after, lastVerifiedAt: null }).toEqual(before);
  });
});

describe("lotFromCreate", () => {
  it("sunucu varsayılanlarıyla sürüm 1 lot üretir", () => {
    const l = lotFromCreate(LOT, { catalogItemId: ITEM, quantity: 2, unit: "adet", dateType: "TETT", expiresOn: "2027-03-31" }, T0);
    expect(l).toMatchObject({ id: LOT, version: 1, status: "active", datePrecision: "day", needsCheck: false, productId: null });
  });
});

describe("shouldAcceptServerLot / rebaseLot", () => {
  it("sürüm geriye gitmez", () => {
    expect(shouldAcceptServerLot(undefined, { version: 1 })).toBe(true);
    expect(shouldAcceptServerLot({ version: 4 }, { version: 3 })).toBe(false);
    expect(shouldAcceptServerLot({ version: 4 }, { version: 4 })).toBe(true);
  });

  it("bekleyen güncellemeler sunucu satırının üzerine sırayla yeniden uygulanır", () => {
    const server = lot({ quantity: 10, version: 5, note: "sunucu" });
    const pending = [upd({ quantity: 3 }), upd({ expiresOn: "2027-08-31", datePrecision: "month" }), upd({ quantity: 2 })];
    const r = rebaseLot(server, pending, "2026-12-09");
    expect(r).toMatchObject({ quantity: 2, expiresOn: "2027-08-31", datePrecision: "month", note: "sunucu", version: 5 });
  });

  it("başka lotların ve oluşturma kayıtlarının yaması uygulanmaz", () => {
    const other = { ...upd({ quantity: 99 }), lotId: "11111111-1111-4111-8111-111111111111" } as SyncMutation;
    expect(rebaseLot(lot(), [other], "2026-12-09").quantity).toBe(4);
  });
});

describe("canCoalesce / coalesceUpdates", () => {
  const now = Date.parse(T0) + 5_000;
  it("aynı lotun art arda yalnızca-miktar güncellemeleri birleşir", () => {
    const a = upd({ quantity: 3 });
    const b = upd({ quantity: 2 }, "2026-12-09T10:00:04.000Z");
    expect(canCoalesce({ mutation: a, sending: 0 }, b, now)).toBe(true);
    const c = coalesceUpdates(a, b);
    expect(c).toMatchObject({ id: a.id, patch: { quantity: 2 }, at: b.at, baseVersion: 3 });
  });

  it("gönderilmekte olan, farklı lot, farklı alan, farklı işlem ya da süre aşımı birleşmez", () => {
    const a = upd({ quantity: 3 });
    expect(canCoalesce({ mutation: a, sending: 1 }, upd({ quantity: 2 }), now)).toBe(false);
    expect(canCoalesce({ mutation: a, sending: 0 }, { ...upd({ quantity: 2 }), lotId: "11111111-1111-4111-8111-111111111111" } as SyncMutation, now)).toBe(false);
    expect(canCoalesce({ mutation: a, sending: 0 }, upd({ quantity: 2, note: "x" }), now)).toBe(false);
    expect(canCoalesce({ mutation: a, sending: 0 }, upd({ quantity: 2 }, T0, { action: "consume" }), now)).toBe(false);
    expect(canCoalesce({ mutation: a, sending: 0 }, upd({ quantity: 2 }), Date.parse(T0) + 16_000)).toBe(false);
    expect(canCoalesce(undefined, upd({ quantity: 2 }), now)).toBe(false);
  });
});

describe("filterConflicts", () => {
  const base = { conflicts: ["quantity", "expiresOn"], baseVersion: 3, userId: "me", before: { quantity: 5, expiresOn: "2027-01-31" } };

  it("yalnızca başka kullanıcının değiştirdiği ve farklı değer yazılan alanlar kalır", () => {
    const fields = filterConflicts({
      ...base,
      auditRows: [
        { version: 4, userId: "other", change: { quantity: { from: 4, to: 5 } } },
        { version: 5, userId: "me", change: { expiresOn: { from: null, to: "2027-01-31" } } },
      ],
      patch: { quantity: 2, expiresOn: "2027-08-31" },
    });
    expect(fields).toEqual(["quantity"]);
  });

  it("aynı değeri yazan iki kişi çakışma sayılmaz; eski sürüm satırları yok sayılır", () => {
    expect(
      filterConflicts({ ...base, auditRows: [{ version: 4, userId: "other", change: { quantity: {} } }], patch: { quantity: 5 } }),
    ).toEqual([]);
    expect(
      filterConflicts({ ...base, auditRows: [{ version: 3, userId: "other", change: { quantity: {} } }], patch: { quantity: 1 } }),
    ).toEqual([]);
  });
});

describe("zaman yardımcıları", () => {
  const now = new Date("2026-12-09T10:00:00.000Z");
  it("istemci zamanı gelecekten şimdiye, 30 günden eskiden alt sınıra çekilir", () => {
    expect(clampMutationTime("2027-01-01T00:00:00.000Z", now).toISOString()).toBe(now.toISOString());
    expect(clampMutationTime("2020-01-01T00:00:00.000Z", now).toISOString()).toBe("2026-11-09T10:00:00.000Z");
    expect(clampMutationTime("2026-12-09T09:00:00.000Z", now).toISOString()).toBe("2026-12-09T09:00:00.000Z");
    expect(clampMutationTime("bozuk", now)).toBe(now);
  });

  it("imleçten pay düşülür; gelecek imleç şimdiye çekilir", () => {
    expect(sinceWithSkew(null, now)).toBeNull();
    expect(sinceWithSkew("2026-12-09T09:00:00.000Z", now, 30_000)?.toISOString()).toBe("2026-12-09T08:59:30.000Z");
    expect(sinceWithSkew("2030-01-01T00:00:00.000Z", now, 30_000)?.toISOString()).toBe("2026-12-09T09:59:30.000Z");
  });
});
