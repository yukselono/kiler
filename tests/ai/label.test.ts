/**
 * Fotoğraftan etiket okuma: model çıktısının doğrulanması, Claude isteğinin biçimi (sahte istemci; gerçek API
 * çağrılmaz) ve hane/genel günlük kota. PGlite ile.
 */
import type Anthropic from "@anthropic-ai/sdk";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  LABEL_MODEL,
  type LabelCatalogItem,
  type LabelOutput,
  LabelReadError,
  labelContextText,
  labelModel,
  readLabel,
  toLabelReading,
} from "@/lib/ai/label";
import { aiDailyCap, aiEnabled, aiHouseholdDailyLimit, checkAiQuota, recordAiUsage } from "@/lib/ai/quota";
import type { Db } from "@/lib/db/client";
import { createTestDb, makeHousehold, makeUser } from "../settings/db";

const TODAY = "2026-12-10";
const CATALOG: LabelCatalogItem[] = [
  { id: "11111111-1111-4111-8111-111111111111", name: "Ton balığı", category: "Konserve" },
  { id: "22222222-2222-4222-8222-222222222222", name: "Uzun ömürlü süt", category: "Süt ürünleri" },
];

const blank: LabelOutput = {
  isProduct: true,
  name: null,
  brand: null,
  barcode: null,
  packSize: null,
  packUnit: null,
  kcalPerPack: null,
  dateType: null,
  expiresYear: null,
  expiresMonth: null,
  expiresDay: null,
  catalogIndex: null,
  note: null,
};
const out = (over: Partial<LabelOutput>): LabelOutput => ({ ...blank, ...over });

describe("toLabelReading", () => {
  it("geçerli barkodu tutar, kontrol hanesi tutmayanı atar", () => {
    expect(toLabelReading(out({ barcode: "4006381333931" }), CATALOG, TODAY).barcode).toBe("4006381333931");
    expect(toLabelReading(out({ barcode: "4 006381 333931" }), CATALOG, TODAY).barcode).toBe("4006381333931");
    expect(toLabelReading(out({ barcode: "4006381333932" }), CATALOG, TODAY).barcode).toBeNull();
    expect(toLabelReading(out({ barcode: "123" }), CATALOG, TODAY).barcode).toBeNull();
  });

  it("gün, ay-yıl ve geçersiz tarihleri ayırır", () => {
    const day = toLabelReading(out({ expiresYear: 2027, expiresMonth: 3, expiresDay: 15, dateType: "SKT" }), CATALOG, TODAY);
    expect(day.date).toEqual({ iso: "2027-03-15", precision: "day", type: "SKT" });

    const month = toLabelReading(out({ expiresYear: 2028, expiresMonth: 2, dateType: "TETT" }), CATALOG, TODAY);
    expect(month.date).toEqual({ iso: "2028-02-29", precision: "month", type: "TETT" });

    expect(toLabelReading(out({ expiresYear: 2027, expiresMonth: 2, expiresDay: 30 }), CATALOG, TODAY).date).toBeNull();
    expect(toLabelReading(out({ expiresYear: 2027, expiresMonth: 13 }), CATALOG, TODAY).date).toBeNull();
    expect(toLabelReading(out({ expiresYear: 1999, expiresMonth: 1 }), CATALOG, TODAY).date).toBeNull();
    expect(toLabelReading(out({ expiresYear: 2027 }), CATALOG, TODAY).date).toBeNull();
    // Tür okunamadıysa tarih yine alınır, tür boş kalır (form kalemin varsayılanını kullanır)
    expect(toLabelReading(out({ expiresYear: 2027, expiresMonth: 6 }), CATALOG, TODAY).date?.type).toBeNull();
  });

  it("katalog numarasını kimliğe çevirir, aralık dışını atar", () => {
    expect(toLabelReading(out({ catalogIndex: 1 }), CATALOG, TODAY).catalogItemId).toBe(CATALOG[1].id);
    expect(toLabelReading(out({ catalogIndex: 2 }), CATALOG, TODAY).catalogItemId).toBeNull();
    expect(toLabelReading(out({ catalogIndex: -1 }), CATALOG, TODAY).catalogItemId).toBeNull();
  });

  it("paket, kalori ve metinleri temizler", () => {
    const r = toLabelReading(
      out({ name: "  Zeytinyağlı \n ton balığı ", brand: "", packSize: 0, packUnit: "g", kcalPerPack: 412.6, note: "  " }),
      CATALOG,
      TODAY,
    );
    expect(r.name).toBe("Zeytinyağlı ton balığı");
    expect(r.brand).toBeNull();
    expect(r.packSize).toBeNull();
    expect(r.packUnit).toBeNull();
    expect(r.kcalPerPack).toBe(413);
    expect(r.note).toBeNull();
    expect(toLabelReading(out({ packSize: 1.5, packUnit: "L" }), CATALOG, TODAY)).toMatchObject({ packSize: 1.5, packUnit: "L" });
  });
});

describe("labelContextText", () => {
  it("bugünü ve numaralı kataloğu verir", () => {
    expect(labelContextText(CATALOG, TODAY)).toBe(
      "Today is 2026-12-10.\n\nHousehold catalog:\n0. Ton balığı (Konserve)\n1. Uzun ömürlü süt (Süt ürünleri)",
    );
  });
});

function fakeClient(response: Record<string, unknown>) {
  const parse = vi.fn<(params: unknown, opts?: unknown) => Promise<unknown>>(async () => ({
    model: LABEL_MODEL,
    usage: { input_tokens: 1200, output_tokens: 150, cache_creation_input_tokens: 0, cache_read_input_tokens: 300 },
    ...response,
  }));
  return { client: { beta: { messages: { parse } } } as unknown as Anthropic, parse };
}

describe("readLabel", () => {
  const images = [{ mediaType: "image/jpeg" as const, data: "QUJD" }];

  it("varsayılan olarak Haiku 5.5'i yapılandırılmış çıktı ve düşük eforla, yedek modelsiz çağırır", async () => {
    const { client, parse } = fakeClient({
      stop_reason: "end_turn",
      parsed_output: out({ name: "Ton balığı", catalogIndex: 0, expiresYear: 2028, expiresMonth: 5, dateType: "TETT" }),
    });
    const res = await readLabel({ images, catalog: CATALOG, today: TODAY, client });

    expect(res.reading).toMatchObject({ name: "Ton balığı", catalogItemId: CATALOG[0].id, date: { iso: "2028-05-31", precision: "month" } });
    expect(res).toMatchObject({ model: LABEL_MODEL, inputTokens: 1500, outputTokens: 150 });

    const [params, opts] = parse.mock.calls[0] as [Record<string, unknown>, Record<string, unknown>];
    expect(params).toMatchObject({ model: "claude-haiku-5-5", output_config: { effort: "low" } });
    // Haiku 5.5'te sunucu tarafı yedek yok: fallbacks gönderilirse ret yine ret kalır, model listesi 400 döner.
    expect(params).not.toHaveProperty("fallbacks");
    expect(params).not.toHaveProperty("betas");
    expect(params).not.toHaveProperty("thinking");
    expect(params).not.toHaveProperty("temperature");
    expect((params.output_config as { format: { type: string } }).format.type).toBe("json_schema");
    const content = (params.messages as { content: Record<string, unknown>[] }[])[0].content;
    expect(content[0]).toMatchObject({ type: "text", cache_control: { type: "ephemeral" } });
    expect(content[1]).toEqual({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: "QUJD" } });
    expect(opts).toMatchObject({ maxRetries: 1 });
  });

  it("Sonnet 5.5 seçilince sunucu tarafı yedek modeli açar", async () => {
    const { client, parse } = fakeClient({ stop_reason: "end_turn", parsed_output: out({}) });
    await readLabel({ images, catalog: CATALOG, today: TODAY, model: "claude-sonnet-5-5", client });
    expect(parse.mock.calls[0][0]).toMatchObject({
      model: "claude-sonnet-5-5",
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
  });

  it("modeli ortamdan seçer, bilinmeyen değerde Haiku'da kalır", () => {
    expect(labelModel({})).toBe("claude-haiku-5-5");
    expect(labelModel({ AI_LABEL_MODEL: "claude-sonnet-5-5" })).toBe("claude-sonnet-5-5");
    expect(labelModel({ AI_LABEL_MODEL: "claude-opus-5-5" })).toBe("claude-haiku-5-5");
  });

  it("reddi ve yarım çıktıyı kullanım bilgisiyle bildirir", async () => {
    const refused = fakeClient({ stop_reason: "refusal", parsed_output: null });
    const err = await readLabel({ images, catalog: CATALOG, today: TODAY, client: refused.client }).catch((e) => e);
    expect(err).toBeInstanceOf(LabelReadError);
    expect(err).toMatchObject({ code: "refused", usage: { inputTokens: 1500, outputTokens: 150 } });

    const cut = fakeClient({ stop_reason: "max_tokens", parsed_output: null });
    await expect(readLabel({ images, catalog: CATALOG, today: TODAY, client: cut.client })).rejects.toMatchObject({ code: "incomplete" });

    const empty = fakeClient({ stop_reason: "end_turn", parsed_output: null });
    await expect(readLabel({ images, catalog: CATALOG, today: TODAY, client: empty.client })).rejects.toMatchObject({ code: "incomplete" });
  });
});

describe("kota", () => {
  let db: Db;
  let client: PGlite;
  let userId: string;
  let hhA: string;
  let hhB: string;
  const NOW = new Date("2026-12-10T12:00:00Z");
  const row = { model: LABEL_MODEL, inputTokens: 1000, outputTokens: 100, ok: true };

  beforeAll(async () => {
    ({ db, client } = await createTestDb());
    const u = await makeUser(db, { email: "kota@example.com" });
    userId = u.id;
    hhA = (await makeHousehold(db, u, { name: "A" })).id;
    hhB = (await makeHousehold(db, u, { name: "B" })).id;
  });
  afterAll(async () => {
    await client.close();
  });

  it("ortam değişkenlerini okur", () => {
    expect(aiEnabled({})).toBe(false);
    expect(aiEnabled({ ANTHROPIC_API_KEY: "  " })).toBe(false);
    expect(aiEnabled({ ANTHROPIC_API_KEY: "sk-ant-x" })).toBe(true);
    expect(aiHouseholdDailyLimit({})).toBe(30);
    expect(aiHouseholdDailyLimit({ AI_HOUSEHOLD_DAILY_LIMIT: "5" })).toBe(5);
    expect(aiHouseholdDailyLimit({ AI_HOUSEHOLD_DAILY_LIMIT: "abc" })).toBe(30);
    expect(aiDailyCap({ AI_DAILY_CAP: "0" })).toBe(0);
  });

  it("hane sınırı son 24 saati sayar, başarısız denemeler dahil", async () => {
    const env = { AI_HOUSEHOLD_DAILY_LIMIT: "2", AI_DAILY_CAP: "100" };
    expect(await checkAiQuota(db, hhA, NOW, env)).toEqual({ ok: true, remaining: 2 });
    await recordAiUsage(db, { householdId: hhA, userId, ...row }, new Date(NOW.getTime() - 25 * 3_600_000)); // dünden
    await recordAiUsage(db, { householdId: hhA, userId, ...row }, NOW);
    await recordAiUsage(db, { householdId: hhA, userId, ...row, ok: false }, NOW);
    expect(await checkAiQuota(db, hhA, NOW, env)).toEqual({ ok: false, reason: "household" });
    expect(await checkAiQuota(db, hhB, NOW, env)).toEqual({ ok: true, remaining: 2 });
  });

  it("genel tavan tüm haneleri durdurur", async () => {
    expect(await checkAiQuota(db, hhB, NOW, { AI_HOUSEHOLD_DAILY_LIMIT: "10", AI_DAILY_CAP: "2" })).toEqual({ ok: false, reason: "global" });
  });
});
