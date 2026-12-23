import { describe, expect, it } from "vitest";
import { todoItems } from "@/lib/dashboard/today";

describe("Bugün kartı", () => {
  it("uyarı, tarihi geçen ve geciken kontroller bugüne; sonraki kontroller haftaya", () => {
    const { due, upcoming } = todoItems({
      today: "2026-12-22",
      alerts: [{ id: "a", title: "Don uyarısı", href: null }],
      expired: [{ id: "l", title: "Etimek", daysLeft: -6, locationName: "Mutfak", status: "active", amount: "2 paket" }],
      checks: [
        { id: "c1", kind: "recharge", subject: "Powerbank", nextDueOn: "2026-12-19" },
        { id: "c2", kind: "freeze_test", subject: null, nextDueOn: "2026-12-22" },
        { id: "c3", kind: "drill", subject: null, nextDueOn: "2026-12-26" },
      ],
    });
    expect(due.map((i) => [i.title, i.note, i.late, i.action.label])).toEqual([
      ["Don uyarısı", "Önemli uyarı", true, "Aç"],
      ["Etimek", "Tarihi 6 gün geçti · Mutfak", true, "Bak"],
      ["Powerbank: şarj edin", "3 gün gecikti", true, "Şarj ettim"],
      ["Donma testi yapın", "Son gün bugün", false, "Yaptım"],
    ]);
    expect(upcoming).toMatchObject([{ title: "Aile tatbikatı yapın", note: "4 gün sonra", action: { type: "link", href: "/tatbikat", label: "Başlat" } }]);
  });
});
