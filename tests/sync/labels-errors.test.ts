import { describe, expect, it } from "vitest";
import { z } from "zod";
import { isTransientDbError, rejectionMessage } from "@/lib/sync/errors";
import { conflictFieldsText, conflictMessage, joinTr } from "@/lib/sync/labels";

describe("Türkçe çakışma metinleri", () => {
  it("alanları tekilleştirip 've' ile birleştirir", () => {
    expect(joinTr([])).toBe("");
    expect(joinTr(["miktar"])).toBe("miktar");
    expect(joinTr(["miktar", "konum", "tarih"])).toBe("miktar, konum ve tarih");
    expect(conflictFieldsText(["quantity", "expiresOn", "datePrecision"])).toBe("miktar ve tarih");
  });

  it("bildirim metni", () => {
    expect(conflictMessage("Ton balığı", ["quantity"])).toBe(
      "Ton balığı: miktar başka biri tarafından da değiştirilmişti; sizin girdiğiniz değer kaydedildi.",
    );
  });
});

describe("hata sınıflandırma", () => {
  it("bağlantı ve kilitlenme hataları geçicidir", () => {
    expect(isTransientDbError({ code: "ECONNRESET" })).toBe(true);
    expect(isTransientDbError({ code: "40001" })).toBe(true);
    expect(isTransientDbError({ code: "57P01" })).toBe(true);
    expect(isTransientDbError(new Error("Connection terminated unexpectedly"))).toBe(true);
    expect(isTransientDbError({ message: "wrapped", cause: { code: "08006" } })).toBe(true);
  });

  it("kısıt ve doğrulama hataları kalıcıdır", () => {
    expect(isTransientDbError({ code: "23505" })).toBe(false);
    expect(isTransientDbError(new Error("Lot bulunamadı."))).toBe(false);
    expect(isTransientDbError(null)).toBe(false);
  });

  it("kalıcı hatalar kısa Türkçe metne çevrilir", () => {
    const zerr = z.object({ quantity: z.number().min(0) }).safeParse({ quantity: -1 }).error;
    expect(rejectionMessage(zerr)).toMatch(/^Geçersiz değer \(quantity\)/);
    expect(rejectionMessage({ code: "23503" })).toBe("Bağlı kayıt (kalem, ürün ya da konum) bulunamadı.");
    expect(rejectionMessage(new Error("Lot bulunamadı."))).toBe("Lot bulunamadı.");
    expect(rejectionMessage(new Error("relation \"lot\" does not exist"))).toBe("Değişiklik uygulanamadı.");
  });
});
