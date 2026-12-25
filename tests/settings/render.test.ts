/**
 * Ayarlar istemci bileşenleri için duman testi: sunucuda (SSR) hatasız çiziliyorlar mı ve temel metinler
 * görünüyor mu? Sunucu işlemleri ve yönlendirici taklit edilir (veritabanı ya da oturum gerekmez).
 */
import { createElement, type FunctionComponent } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const noop = vi.fn(async () => ({ ok: true as const, data: undefined }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, back: () => {}, prefetch: () => {} }),
  usePathname: () => "/ayarlar",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/app/(app)/ayarlar/actions", () => ({ switchHouseholdAction: noop }));
vi.mock("@/app/(app)/ayarlar/hane/actions", () => ({ saveHouseholdAction: noop }));
vi.mock("@/app/(app)/ayarlar/kisiler/actions", () => ({
  savePersonAction: noop,
  removePersonAction: noop,
  savePetAction: noop,
  removePetAction: noop,
  grantHealthConsentAction: noop,
  withdrawHealthConsentAction: noop,
}));
vi.mock("@/app/(app)/ayarlar/konumlar/actions", () => ({
  saveLocationAction: noop,
  removeLocationAction: noop,
  recordFreezeTestAction: noop,
  rotateQrTokenAction: noop,
}));
vi.mock("@/app/(app)/ayarlar/cihazlar/actions", () => ({
  saveDeviceAction: noop,
  removeDeviceAction: noop,
  addDefaultDevicesAction: noop,
}));
vi.mock("@/app/(app)/ayarlar/katsayilar/actions", () => ({ saveParamsAction: noop, resetAllParamsAction: noop }));
vi.mock("@/app/(app)/ayarlar/bildirimler/actions", () => ({ saveNotifyAction: noop }));
vi.mock("@/app/(app)/ayarlar/uyeler/actions", () => ({
  inviteMemberAction: noop,
  revokeInviteAction: noop,
  changeRoleAction: noop,
  removeMemberAction: noop,
}));
vi.mock("@/app/(app)/ayarlar/hesap/actions", () => ({
  leaveHouseholdAction: noop,
  deleteHouseholdAction: noop,
  requestAccountDeletionCodeAction: noop,
  deleteAccountAction: noop,
  revokeSessionAction: noop,
  revokeOtherSessionsAction: noop,
}));
vi.mock("@/app/davet/[token]/actions", () => ({ acceptInviteAction: noop }));

const HH = "11111111-1111-4111-8111-111111111111";

function render<P extends object>(component: FunctionComponent<P>, props: P): string {
  return renderToString(createElement(component, props));
}

/** SSR çıktısındaki metin (etiketler ve HTML varlıkları ayıklanmış) */
function text(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

describe("ayarlar bileşenleri SSR", () => {
  it("katsayı düzenleyici: varsayılanlar ve elle değiştirilen değerler", async () => {
    const { ParamsEditor } = await import("@/components/settings/params-editor");
    const plain = text(render(ParamsEditor, { householdId: HH, overrides: {}, writable: true }));
    expect(plain).toContain("Tüm değerler varsayılan.");
    expect(plain).toContain("Varsayılan:");
    expect(plain).toContain("Tümünü varsayılana döndür");

    const { PARAM_FIELDS } = await import("@/components/settings/param-fields");
    const numeric = PARAM_FIELDS.find((f) => f.kind === "number" || f.kind === "integer");
    expect(numeric).toBeDefined();
    const [section, key] = numeric!.path.split(".");
    const { DEFAULT_PARAMS, getParam } = await import("@/lib/engine/params");
    const overrides = { [section]: { [key]: (getParam(DEFAULT_PARAMS, numeric!.path) as number) + 1 } };
    const html = render(ParamsEditor, { householdId: HH, overrides: overrides as never, writable: false });
    expect(text(html)).toContain("1 değer elle değiştirildi.");
    expect(text(html)).toContain("elle");
    // izleyici: düzenleme düğmeleri yok, alanlar kilitli
    expect(text(html)).not.toContain("Tümünü varsayılana döndür");
    expect(html).toMatch(/<fieldset[^>]*disabled/);
  });

  it("bildirim formu", async () => {
    const { NotifyForm } = await import("@/components/settings/notify-form");
    const { resolveNotify } = await import("@/lib/notify");
    const plain = text(
      render(NotifyForm, { householdId: HH, householdName: "Deniz Evi", email: "a@example.com", initial: resolveNotify({}) }),
    );
    expect(plain).toContain("Tüm e-postaları durdur");
    expect(plain).toContain("Haftalık özet");
    expect(plain).toContain("Deniz Evi");
  });

  it("üyeler: sahip ve izleyici görünümü", async () => {
    const { MembersManager } = await import("@/components/settings/members-manager");
    const members = [
      { userId: "u1", name: "Ayşe", email: "ayse@example.com", role: "owner" as const, isSelf: true },
      { userId: "u2", name: "", email: "mert@example.com", role: "viewer" as const, isSelf: false },
    ];
    const invites = [
      { id: "i1", email: "can@example.com", role: "editor" as const, expiresLabel: "7 gün içinde dolar", invitedBy: "Ayşe" },
    ];
    const owner = text(render(MembersManager, { householdId: HH, householdName: "Deniz Evi", members, invites, isOwner: true }));
    expect(owner).toContain("Hanenin tek sahibi.");
    expect(owner).toContain("Davet gönder");
    expect(owner).toContain("can@example.com");

    const viewer = text(
      render(MembersManager, { householdId: HH, householdName: "Deniz Evi", members, invites: [], isOwner: false }),
    );
    expect(viewer).not.toContain("Davet gönder");
    expect(viewer).toContain("hane sahibi olmalısınız");
  });

  it("hesap: tek sahip ayrılamaz, hane silme yalnızca sahibe", async () => {
    const { HouseholdDangerZone } = await import("@/components/settings/account-actions");
    const sole = render(HouseholdDangerZone, {
      householdId: HH,
      householdName: "Deniz Evi",
      isOwner: true,
      soleOwner: true,
      memberCount: 2,
    });
    expect(text(sole)).toContain("Ayrılmadan önce Üyeler sayfasından başka bir üyeyi sahip yapın.");
    expect(text(sole)).toContain("Haneyi sil");
    expect(sole).toMatch(/<button[^>]*disabled[^>]*>(?:(?!<\/button>)[\s\S])*Haneden ayrıl/);

    const editor = text(
      render(HouseholdDangerZone, { householdId: HH, householdName: "Deniz Evi", isOwner: false, soleOwner: false, memberCount: 2 }),
    );
    expect(editor).not.toContain("Haneyi sil");
  });

  it("hane, kişiler, konumlar, cihazlar ve hane seçici", async () => {
    const { HouseholdForm } = await import("@/components/settings/household-form");
    const { DEFAULT_HOME } = await import("@/components/app/household-editors");
    const hane = text(
      render(HouseholdForm, {
        initial: {
          householdId: HH,
          name: "Deniz Evi",
          country: "TR",
          city: "İzmir",
          district: "",
          home: DEFAULT_HOME,
          winterStart: { month: 10, day: 15 },
          summerStart: { month: 5, day: 15 },
        },
        writable: true,
      }),
    );
    expect(hane).toContain("Kaydet");

    const { PeopleManager } = await import("@/components/settings/people-manager");
    const kisiler = text(
      render(PeopleManager, {
        householdId: HH,
        people: [{ key: "p1", id: "22222222-2222-4222-8222-222222222222", nickname: "Ayşe", birthDate: "1988-05-01", sex: "female" }],
        pets: [{ id: "33333333-3333-4333-8333-333333333333", name: "Pamuk", species: "kedi", foodGPerDay: 60, waterLPerDay: 0.2 }],
        today: "2026-12-09",
        writable: true,
        healthConsent: null,
      }),
    );
    expect(kisiler).toContain("Ayşe");
    expect(kisiler).toContain("Pamuk");

    const { LocationManager } = await import("@/components/settings/location-manager");
    const konumlar = text(
      render(LocationManager, {
        householdId: HH,
        locations: [
          {
            id: "44444444-4444-4444-8444-444444444444",
            form: { name: "Merdiven altı", heated: false, winterMinC: null, summerMaxC: 30 },
            activeLots: 3,
            freezeTestPending: true,
          },
        ],
        writable: true,
      }),
    );
    expect(konumlar).toContain("Merdiven altı");
    expect(konumlar).toContain("Tüm etiketleri yazdır");

    const { DeviceManager } = await import("@/components/settings/device-manager");
    const cihazlar = text(
      render(DeviceManager, {
        householdId: HH,
        devices: [],
        defaults: [
          { name: "Kafa lambası", batteryType: "AAA", batteryCount: 3, runtimeHours: 20, dailyUseHours: 2, count: 2, perAdult: true },
          { name: "Radyo", batteryType: "AA", batteryCount: 2, runtimeHours: 30, dailyUseHours: 3, count: 1, perAdult: false },
        ],
        writable: true,
      }),
    );
    expect(cihazlar).toContain("Kafa lambası");

    const { HouseholdSwitcher } = await import("@/components/settings/household-switcher");
    const switcher = text(
      render(HouseholdSwitcher, {
        currentId: HH,
        households: [
          { id: HH, name: "Deniz Evi", role: "owner" },
          { id: "55555555-5555-4555-8555-555555555555", name: "Annemler", role: "viewer" },
        ],
      }),
    );
    expect(switcher).toContain("Annemler");
  });
});
