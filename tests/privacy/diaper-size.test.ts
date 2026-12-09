/** Bez bedeni (SPEC §5.1): şema doğrulaması ve 3 ayda bir beden kontrolü mesajında kayıtlı beden (SPEC §5.10). */
import { describe, expect, it } from "vitest";
import { evaluate } from "@/lib/alerts/evaluate";
import { MILESTONE_TEXT } from "@/lib/alerts/messages";
import { formatDiaperSize } from "@/lib/person-fields";
import { personSchema } from "@/lib/schemas";
import { makePerson, makeState, only } from "../alerts/helpers";

const sizeCheck = (over: Parameters<typeof makePerson>[2], today: string) => {
  const [c] = only(evaluate(makeState({ people: [makePerson("baby", "2026-06-01", over)] }), today), "AGE_MILESTONE");
  return c?.payload.items.find((i) => i.key === "size_check")?.message;
};

describe("bez bedeni", () => {
  it("şema: listedeki bedenler ve boş değer kabul edilir, başka değer reddedilir", () => {
    const base = { key: "b", nickname: "Bebek", birthDate: "2026-06-01" };
    expect(personSchema.parse({ ...base, diaperSize: "4+" }).diaperSize).toBe("4+");
    expect(personSchema.parse({ ...base, diaperSize: null }).diaperSize).toBeNull();
    const bad = personSchema.safeParse({ ...base, diaperSize: "XL" });
    expect(bad.success).toBe(false);
    expect(bad.error?.issues[0].message).toBe("Bez bedenini listeden seçin.");
  });

  it("3 aylık beden kontrolü kayıtlı bedeni gösterir; beden yoksa eski metin", () => {
    expect(sizeCheck({ usesDiapers: true, diaperSize: "3" }, "2026-09-01")).toContain(`Kayıtlı beden: ${formatDiaperSize("3")}`);
    expect(sizeCheck({ usesDiapers: true }, "2026-09-01")).toBe(MILESTONE_TEXT.size_check_diapers);
    expect(sizeCheck({ usesDiapers: false, diaperSize: "3" }, "2026-09-01")).toBe(MILESTONE_TEXT.size_check_sleepsack);
  });

  it("alerji/beslenme notu: kırpılır, boşsa null, 120 karakter sınırı", () => {
    const base = { key: "a", nickname: "A", birthDate: "1990-01-01" };
    expect(personSchema.parse({ ...base, dietNote: "  glütensiz " }).dietNote).toBe("glütensiz");
    expect(personSchema.parse({ ...base, dietNote: "   " }).dietNote).toBeNull();
    expect(personSchema.safeParse({ ...base, dietNote: "x".repeat(121) }).success).toBe(false);
  });
});
