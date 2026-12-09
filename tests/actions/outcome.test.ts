import { describe, expect, it } from "vitest";
import {
  GENERIC_ERROR_MESSAGE,
  OFFLINE_MESSAGE,
  resolveSuccessMessage,
  settleActionResult,
  STALE_CLIENT_MESSAGE,
  thrownActionMessage,
  UNREACHABLE_MESSAGE,
} from "@/lib/actions/outcome";

describe("settleActionResult", () => {
  it("boş sonuç sunucu yönlendirmesi sayılır", () => {
    expect(settleActionResult(undefined)).toEqual({ kind: "redirected" });
  });

  it("hata iletisini olduğu gibi taşır; boşsa genel ileti", () => {
    expect(settleActionResult({ ok: false, error: "Liste kalemi bulunamadı." })).toEqual({ kind: "error", message: "Liste kalemi bulunamadı." });
    expect(settleActionResult({ ok: false, error: "  " })).toEqual({ kind: "error", message: GENERIC_ERROR_MESSAGE });
  });

  it("başarıda veriyi döndürür; `warning` alanı uyarıya ayrılır", () => {
    expect(settleActionResult({ ok: true, data: 3 })).toEqual({ kind: "ok", data: 3, warning: null });
    expect(settleActionResult({ ok: true, data: undefined })).toEqual({ kind: "ok", data: undefined, warning: null });
    expect(settleActionResult({ ok: true, data: null })).toEqual({ kind: "ok", data: null, warning: null });
    const data = { saved: true, warning: "Kaydedildi ama hedefler hesaplanamadı." };
    expect(settleActionResult({ ok: true, data })).toEqual({ kind: "ok", data, warning: data.warning });
    expect(settleActionResult({ ok: true, data: { warning: "" } })).toMatchObject({ kind: "ok", warning: null });
  });
});

describe("thrownActionMessage", () => {
  it("çevrimdışıyken bağlantı iletisi", () => {
    expect(thrownActionMessage(new TypeError("Failed to fetch"), false)).toBe(OFFLINE_MESSAGE);
  });

  it("ağ hatasında sunucuya ulaşılamadı", () => {
    expect(thrownActionMessage(new TypeError("Failed to fetch"), true)).toBe(UNREACHABLE_MESSAGE);
    expect(thrownActionMessage(undefined, true)).toBe(UNREACHABLE_MESSAGE);
  });

  it("yeni dağıtımdan sonra bulunamayan sunucu işlemi: sayfayı yenile", () => {
    expect(thrownActionMessage(new Error('Server Action "abc123" was not found on the server.'), true)).toBe(STALE_CLIENT_MESSAGE);
    expect(
      thrownActionMessage(new Error('Failed to find Server Action "abc". This request might be from an older or newer deployment.'), true),
    ).toBe(STALE_CLIENT_MESSAGE);
  });
});

describe("resolveSuccessMessage", () => {
  it("sabit metin, veriye bağlı metin ya da hiç", () => {
    expect(resolveSuccessMessage("Kaydedildi.", 1)).toBe("Kaydedildi.");
    expect(resolveSuccessMessage((n: number) => `${n} kalem eklendi.`, 2)).toBe("2 kalem eklendi.");
    expect(resolveSuccessMessage(null, 1)).toBeNull();
    expect(resolveSuccessMessage(undefined, 1)).toBeNull();
  });
});
