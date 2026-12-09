import { describe, expect, it } from "vitest";
import { alertKey, reconcile, toAlertFields, type ExistingAlert } from "@/lib/alerts/dedupe";
import { evaluate } from "@/lib/alerts/evaluate";
import type { AlertCandidate } from "@/lib/alerts/types";
import { addDays } from "@/lib/dates";
import { AlertStore, makeLot, makeState } from "./helpers";

const NOW = new Date("2026-12-10T05:00:00Z");
const candidate = (subjectId: string, threshold = "14"): AlertCandidate =>
  evaluate(makeState({ lots: [makeLot(subjectId, { expiresOn: addDays("2026-12-10", Number(threshold) - 1) })] }), "2026-12-10").find(
    (c) => c.rule === "EXPIRY_SOON",
  )!;

type Row = ExistingAlert & { title: string };
const row = (id: string, subjectId: string, state: ExistingAlert["state"], over: Partial<Row> = {}): Row => ({
  id,
  rule: "EXPIRY_SOON",
  subjectType: "lot",
  subjectId,
  threshold: "14",
  state,
  snoozeUntil: null,
  title: `kayıt ${id}`,
  ...over,
});

describe("reconcile (SPEC §7.2)", () => {
  it("anahtar = kural|nesne türü|nesne|eşik", () => {
    expect(alertKey({ rule: "EXPIRY_SOON", subjectType: "lot", subjectId: "L1", threshold: "14" })).toBe("EXPIRY_SOON|lot|L1|14");
    expect(alertKey(candidate("L1"))).toBe("EXPIRY_SOON|lot|L1|14");
  });

  it("yeni → create; resolved → reopen; open/notified/acknowledged → touch; aday olmayan → resolve", () => {
    const existing = [
      row("r", "resolved-lot", "resolved"),
      row("o", "open-lot", "open"),
      row("n", "notified-lot", "notified"),
      row("a", "ack-lot", "acknowledged"),
      row("gone", "gone-lot", "notified"),
      row("gone-ack", "gone-ack-lot", "acknowledged"),
      row("old", "old-lot", "resolved"),
    ];
    const cs = ["new-lot", "resolved-lot", "open-lot", "notified-lot", "ack-lot"].map((id) => candidate(id));
    const r = reconcile(existing, cs, NOW);
    expect(r.create.map((c) => c.subjectId)).toEqual(["new-lot"]);
    expect(r.reopen.map((m) => m.alert.id)).toEqual(["r"]);
    expect(r.touch.map((m) => m.alert.id)).toEqual(["o", "n", "a"]);
    expect(r.unsnooze).toEqual([]);
    expect(r.resolve.map((a) => a.id)).toEqual(["gone", "gone-ack"]); // zaten çözülmüş olan tekrar çözülmez
    // kayıt tipi korunur (ör. Drizzle AlertRow)
    expect(r.touch[0].alert.title).toBe("kayıt o");
    expect(r.touch[0].candidate.subjectId).toBe("open-lot");
  });

  it("erteleme süresi dolmuş ve hâlâ aday → unsnooze; dolmamış → touch; aday değil → resolve", () => {
    const existing = [
      row("expired", "s1", "snoozed", { snoozeUntil: new Date("2026-12-10T04:59:59Z") }),
      row("exact", "s2", "snoozed", { snoozeUntil: NOW }),
      row("future", "s3", "snoozed", { snoozeUntil: new Date("2026-12-17T05:00:00Z") }),
      row("nodate", "s4", "snoozed", { snoozeUntil: null }),
      row("gone", "s5", "snoozed", { snoozeUntil: new Date("2026-12-17T05:00:00Z") }),
    ];
    const r = reconcile(existing, ["s1", "s2", "s3", "s4"].map((id) => candidate(id)), NOW);
    expect(r.unsnooze.map((m) => m.alert.id)).toEqual(["expired", "exact", "nodate"]);
    expect(r.touch.map((m) => m.alert.id)).toEqual(["future"]);
    expect(r.resolve.map((a) => a.id)).toEqual(["gone"]);
  });

  it("ertelenen uyarı süre dolunca yeniden gönderilir (depo simülasyonu)", () => {
    const state = makeState({ lots: [makeLot("L", { expiresOn: "2026-12-20" })] });
    const store = new AlertStore();
    store.run(state, "2026-12-09", new Date("2026-12-09T05:00:00Z"));
    expect(store.dispatch().map((a) => a.threshold)).toEqual(["14"]);
    // kullanıcı 1 gün erteledi
    Object.assign(store.alerts[0], { state: "snoozed", snoozeUntil: new Date("2026-12-10T09:00:00Z") });
    store.run(state, "2026-12-10", new Date("2026-12-10T05:00:00Z"));
    expect(store.dispatch()).toEqual([]); // erteleme sürüyor
    expect(store.alerts[0].state).toBe("snoozed");
    store.run(state, "2026-12-11", new Date("2026-12-11T05:00:00Z"));
    expect(store.dispatch().map((a) => a.id)).toEqual([store.alerts[0].id]); // yeniden gönderildi
    expect(store.alerts[0]).toMatchObject({ sends: 2, state: "notified", snoozeUntil: null });
  });

  it("aynı anahtar iki kez gelirse ilki alınır", () => {
    const c = candidate("dup");
    const r = reconcile([], [c, { ...c, title: "ikinci" }], NOW);
    expect(r.create).toHaveLength(1);
    expect(r.create[0].title).toBe(c.title);
  });
});

describe("toAlertFields", () => {
  it("mesaj yükün içine yazılır; send_after = max(şimdi, notBefore)", () => {
    const c = candidate("L1");
    const fields = toAlertFields(c, NOW);
    expect(fields).toMatchObject({
      rule: "EXPIRY_SOON",
      subjectType: "lot",
      subjectId: "L1",
      threshold: "14",
      severity: "high",
      channel: "instant",
      title: c.title,
      sendAfter: NOW,
    });
    expect(fields.payload.message).toBe(c.message);
    expect(fields.payload.daysLeft).toBe(13);

    const order = evaluate(
      makeState({
        orderLines: [
          { id: "ol", orderId: "o", title: "Pil", eta: "2026-12-10", receivedOn: null, orderStatus: "placed", site: "Hepsiburada", orderNo: null },
        ],
      }),
      "2026-12-10",
    )[0];
    expect(toAlertFields(order, NOW, "Europe/Istanbul").sendAfter).toEqual(new Date("2026-12-10T15:00:00Z"));
  });
});
