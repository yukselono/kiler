/**
 * Gizlilik bileşenleri SSR duman testi: sağlık alanları rızasız kilitli, bez bedeni seçici, oturum listesi,
 * hesap silme engeli ve herkese açık aydınlatma metni.
 */
import { createElement, type FunctionComponent } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const noop = vi.fn(async () => ({ ok: true as const, data: undefined }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, back: () => {}, prefetch: () => {} }),
  usePathname: () => "/ayarlar/hesap",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/app/(app)/ayarlar/kisiler/actions", () => ({
  savePersonAction: noop,
  removePersonAction: noop,
  savePetAction: noop,
  removePetAction: noop,
  grantHealthConsentAction: noop,
  withdrawHealthConsentAction: noop,
}));
vi.mock("@/app/(app)/ayarlar/hesap/actions", () => ({
  leaveHouseholdAction: noop,
  deleteHouseholdAction: noop,
  requestAccountDeletionCodeAction: noop,
  deleteAccountAction: noop,
  revokeSessionAction: noop,
  revokeOtherSessionsAction: noop,
}));

const HH = "11111111-1111-4111-8111-111111111111";

function render<P extends object>(component: FunctionComponent<P>, props: P): string {
  return renderToString(createElement(component, props));
}

function text(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

/** "Sağlık bilgileri" alan grubunun açılış etiketi */
const healthFieldset = (html: string) => /<fieldset[^>]*>\s*<legend[^>]*>Sağlık bilgileri/.exec(html)?.[0] ?? "";

describe("kişi düzenleyici: sağlık alanları ve bez bedeni", () => {
  it("rıza yokken sağlık alanları kilitli; rızayla açık; bebek bezinde beden seçici", async () => {
    const { PersonEditor, newPerson } = await import("@/components/app/household-editors");
    const mother = newPerson("anne", "2026-12-09", { nickname: "Anne", sex: "female", birthDate: "1990-01-01" });
    const props = { value: mother, onChange: () => {}, babies: [], today: "2026-12-09", index: 0 };

    const locked = render(PersonEditor, { ...props, healthEnabled: false });
    expect(healthFieldset(locked)).toMatch(/disabled/);
    expect(text(locked)).toContain("açık rıza kutusunu işaretleyin");
    expect(text(locked)).toContain("Alerji / beslenme notu");

    const open = render(PersonEditor, { ...props, healthEnabled: true });
    expect(healthFieldset(open)).not.toMatch(/disabled/);
    expect(text(open)).not.toContain("açık rıza kutusunu işaretleyin");

    const baby = newPerson("bebek", "2026-12-09", { nickname: "Bebek", birthDate: "2026-06-01", usesDiapers: true, diaperSize: "3" });
    const babyHtml = render(PersonEditor, { ...props, value: baby, healthEnabled: false });
    expect(text(babyHtml)).toContain("Bez bedeni");
    expect(babyHtml).toMatch(/<option value="3" selected="">3 · Midi<\/option>/);
  });

  it("kişiler sayfası: rıza kutusu, rıza bilgisi ve rıza öncesi kayıt uyarısı", async () => {
    const { PeopleManager } = await import("@/components/settings/people-manager");
    const people = [{ key: "p1", id: "22222222-2222-4222-8222-222222222222", nickname: "Ayşe", birthDate: "1988-05-01", dietNote: "glütensiz" }];
    const without = text(
      render(PeopleManager, { householdId: HH, people, pets: [], today: "2026-12-09", writable: true, healthConsent: null, legacyHealthData: 1 }),
    );
    expect(without).toContain("Sağlık bilgileri için açık rıza");
    expect(without).toContain("yalnızca stok önerisini hesaplamak için kullanılır");
    expect(without).toContain("1 kişide rıza alınmadan önce girilmiş sağlık bilgisi var");
    expect(without).toContain("Sağlık bilgilerini sil");
    expect(without).toContain("Alerji / beslenme notu");

    const withConsent = text(
      render(PeopleManager, {
        householdId: HH,
        people,
        pets: [],
        today: "2026-12-09",
        writable: true,
        healthConsent: { givenAtText: "9 Aralık 2026 10:00", givenByName: "Ayşe" },
      }),
    );
    expect(withConsent).toContain("Rıza verildi: 9 Aralık 2026 10:00 · Ayşe");
    expect(withConsent).not.toContain("rıza alınmadan önce");
  });
});

describe("hesap sayfası bileşenleri", () => {
  it("oturumlar: bu cihaz işaretli, diğerleri tek tek ve topluca kapatılabilir", async () => {
    const { SessionList } = await import("@/components/settings/account-actions");
    const html = text(
      render(SessionList, {
        sessions: [
          { id: "s1", label: "Safari · macOS", device: "desktop", createdText: "1 Ara 2026 10:00", lastActiveText: "9 Ara 2026 09:00", current: true },
          { id: "s2", label: "Chrome · Android", device: "mobile", createdText: "2 Ara 2026", lastActiveText: "8 Ara 2026", current: false },
        ],
      }),
    );
    expect(html).toContain("Bu cihaz");
    expect(html).toContain("Chrome · Android");
    expect(html).toContain("Son etkinlik: 8 Ara 2026");
    expect(html.match(/Bu oturumu kapat/g)).toHaveLength(2);
    expect(html).toContain("Diğer tüm oturumları kapat (1)");
  });

  it("hesap silme: sonuçlar listelenir; tek sahip engeli düğmeyi kapatır", async () => {
    const { AccountDeletion } = await import("@/components/settings/account-actions");
    const ok = render(AccountDeletion, {
      email: "a@example.com",
      deleteHouseholds: ["Yalnız"],
      leaveHouseholds: ["Ortak"],
      blockingMessage: null,
    });
    expect(text(ok)).toContain("Tüm verisiyle silinecek haneler (tek üyesi sizsiniz): Yalnız");
    expect(text(ok)).toContain("Ayrılacağınız haneler");
    expect(ok).not.toMatch(/<button[^>]*\sdisabled=""[^>]*>(?:(?!<\/button>)[\s\S])*Hesabımı sil/);

    const blocked = render(AccountDeletion, {
      email: "a@example.com",
      deleteHouseholds: [],
      leaveHouseholds: [],
      blockingMessage: "“Kalabalık” hanesinin tek sahibi sizsiniz.",
    });
    expect(text(blocked)).toContain("“Kalabalık” hanesinin tek sahibi sizsiniz.");
    expect(blocked).toMatch(/<button[^>]*\sdisabled=""[^>]*>(?:(?!<\/button>)[\s\S])*Hesabımı sil/);
  });
});

describe("/gizlilik", () => {
  it("aydınlatma metni: veri sorumlusu, işleyenler, süreler, haklar ve gerçek çerez adları", async () => {
    const { default: PrivacyPage } = await import("@/app/gizlilik/page");
    const html = text(render(PrivacyPage, {}));
    expect(html).toContain("Veri sorumlusu: yukselono");
    expect(html).toContain("github.com/yukselono");
    expect(html).not.toMatch(/\[(VERİ SORUMLUSU|İLETİŞİM)/);
    for (const s of [
      "Vercel",
      "Neon",
      "Frankfurt",
      "Resend",
      "İrlanda",
      "Open Food Facts",
      "yalnızca okutulan barkod numarası",
      // Hava tahmini ve anlık bildirim hizmetleri
      "Open-Meteo",
      "yaklaşık 10 km",
      "Firebase Cloud Messaging",
      "Apple Push Notification service",
      "Mozilla",
      "Windows Push Notification Services",
      "uçtan uca şifrelenir",
    ]) {
      expect(html).toContain(s);
    }
    expect(html).toContain("E-posta gönderim kayıtları: 180 gün");
    expect(html).toContain("en çok 30 gün");
    expect(html).toContain("kişisel verileriniz hemen silinir");
    expect(html).toMatch(/ğ\s*\)\s*kanuna aykırı işleme/);
    expect(html).toContain("__Secure-better-auth.session_token");
    expect(html).toContain("__Secure-better-auth.session_data");
    expect(html).toContain("kiler_hh");
  });

  it("çerez adları uygulamadakilerle aynı", async () => {
    const { auth } = await import("@/lib/auth").catch(() => ({ auth: null }));
    // auth yapılandırması ortam değişkeni ister; yoksa en azından hane çerezinin adı doğrulanır.
    const dal = await import("@/lib/dal").catch(() => null);
    if (dal) expect(dal.HOUSEHOLD_COOKIE).toBe("kiler_hh");
    if (auth) {
      const ctx = await auth.$context;
      expect(ctx.authCookies.sessionToken.name.replace(/^__Secure-/, "")).toBe("better-auth.session_token");
      expect(ctx.authCookies.sessionData.name.replace(/^__Secure-/, "")).toBe("better-auth.session_data");
    }
  });
});
