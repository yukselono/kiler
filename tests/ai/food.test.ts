import type Anthropic from "@anthropic-ai/sdk";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { askFoodFacts, type FoodQuestion, toFoodFacts } from "@/lib/ai/food";
import { LabelReadError } from "@/lib/ai/label";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { getAutonomy } from "@/lib/services/autonomy";
import { fetchFoodFacts, loadFoodFacts, missingFoodFacts } from "@/lib/services/food-facts";
import { createLot } from "@/lib/services/lots";
import { loadHouseholdModel } from "@/lib/services/model";
import { addReceiptLots } from "@/lib/services/receipt";
import { createImportTestDb } from "../import/db";
import { makeUser } from "../settings/db";
import { catalogId, onboard, TODAY } from "../services/helpers";

const row = (index: number, over = {}) => ({ index, gramsPerUnit: 500, kcalPer100: 355, shelfStable: true, ...over });
const fakeClient = (rows: unknown[] | null, stop_reason = "end_turn") => {
  const parse = vi.fn(async (params: unknown) => ({
    model: "claude-sonnet-5-6",
    stop_reason,
    usage: { input_tokens: 1000, output_tokens: 200 },
    parsed_output: rows && { rows },
    params,
  }));
  return { client: { beta: { messages: { parse } } } as unknown as Anthropic, parse };
};
const q = (key: string, unit = "adet"): FoodQuestion => ({ key, product: "Makarna", receipt: null, item: "Kuru gıda", quantity: 2, unit, pack: null });

describe("askFoodFacts", () => {
  it("Sonnet 5.6'yı yapılandırılmış çıktıyla çağırır; kapalı ayarları göndermez", async () => {
    const { client, parse } = fakeClient([row(0)]);
    const res = await askFoodFacts({ questions: [q("a")], client });
    expect(res.facts.get("a")).toEqual({ unitG: 500, kcalPer100: 355, shelfStable: true });
    const params = parse.mock.calls[0][0] as Record<string, unknown>;
    expect(params).toMatchObject({ model: "claude-sonnet-5-6", fallbacks: "default", output_config: { effort: "medium" } });
    for (const k of ["temperature", "thinking", "tool_choice"]) expect(params).not.toHaveProperty(k);
  });

  it("akla yatmayan değer atılır, olmayan ve yinelenen numara yok sayılır", () => {
    const facts = toFoodFacts({ rows: [row(0, { kcalPer100: 1500, gramsPerUnit: 0 }), row(0), row(7), row(1), row(2, { gramsPerUnit: 90_000 })] }, [q("a"), q("b"), q("c", "paket")]);
    expect([...facts.keys()]).toEqual(["a", "b", "c"]);
    expect(facts.get("a")).toMatchObject({ kcalPer100: null, unitG: null });
    expect(facts.get("b")!.unitG).toBe(500);
    expect(facts.get("c")!.unitG).toBeNull();
  });

  it("ret, yarım ve şemaya uymayan yanıt kullanılmaz", async () => {
    for (const reason of ["refusal", "max_tokens", "schema_enforcement_failed"]) {
      await expect(askFoodFacts({ questions: [q("a")], client: fakeClient([row(0)], reason).client })).rejects.toBeInstanceOf(LabelReadError);
    }
  });
});

describe("fetchFoodFacts", () => {
  let db: Db;
  let pg: PGlite;
  beforeAll(async () => {
    ({ db, client: pg } = await createImportTestDb());
  }, 60_000);
  afterAll(async () => {
    await pg?.close();
  });

  it("stoktaki her gıdayı bir kez sorar, saklar ve gıda gününe yansıtır", async () => {
    const u = await makeUser(db);
    const id = await onboard(db, u.id);
    const add = async (slug: string, quantity: number, unit: string, note?: string) => createLot(db, id, u.id, { catalogItemId: await catalogId(db, slug), quantity, unit, note });
    await add("kuru-gida", 40, "adet", "Fiş: XYZ");
    await add("kuru-gida", 10, "adet", "Fiş: XYZ");
    await add("kuru-gida", 5000, "kcal");
    await add("icme-suyu", 10, "L");
    await add("hazir-yemek-konservesi", 2, "adet", "Evdeki kendi notum");
    await addReceiptLots(db, id, u.id, { source: "fis", rows: [{ newItem: { name: "Ekmek", category: "Gıda" }, quantity: 3, unit: "adet", text: "EKMEK" }] }, TODAY);

    const missing = await missingFoodFacts(db, id);
    expect(missing.map((m) => [m.product, m.receipt])).toEqual(expect.arrayContaining([[null, "XYZ"], [null, null], ["Ekmek", "EKMEK"]]));
    expect(missing).toHaveLength(4);
    const food = async () => (await getAutonomy(db, await loadHouseholdModel(db, id), TODAY))[0].result.resources.find((r) => r.key === "food")!;
    expect((await food()).stock).toBe(50 * 3500 + 5000 + 800);

    const at = (receipt: string | null) => missing.findIndex((m) => m.receipt === receipt);
    const { client, parse } = fakeClient([row(at("XYZ"), { gramsPerUnit: 20, kcalPer100: 400 }), row(missing.findLastIndex((m) => m.receipt === "XYZ"), { gramsPerUnit: 20, kcalPer100: 400 }), row(at(null), { gramsPerUnit: null, kcalPer100: null }), row(at("EKMEK"), { shelfStable: false })]);
    expect(await fetchFoodFacts(db, id, u.id, client)).toEqual({ added: 4, remaining: 0 });
    expect(JSON.stringify(parse.mock.calls[0][0])).not.toContain("kendi notum");
    expect(await fetchFoodFacts(db, id, u.id, client)).toEqual({ added: 0, remaining: 0 });
    expect(parse).toHaveBeenCalledTimes(1);
    // 50 parça × 80 kcal; tanınmayan konserve eski tahminle; ekmek sayılmaz
    expect((await food()).stock).toBe(4000 + 5000 + 800);
    expect(Object.keys(await loadFoodFacts(db, id))).toHaveLength(4);
    expect(await db.select().from(schema.aiUsage)).toMatchObject([{ kind: "food", ok: true }]);
  });

  it("hata olursa kullanım kaydedilir, tahmin aynı kalır", async () => {
    const u = await makeUser(db);
    const id = await onboard(db, u.id);
    await createLot(db, id, u.id, { catalogItemId: await catalogId(db, "kuru-gida"), quantity: 1, unit: "adet" });
    await expect(fetchFoodFacts(db, id, u.id, fakeClient(null, "max_tokens").client)).rejects.toBeInstanceOf(LabelReadError);
    expect(await missingFoodFacts(db, id)).toHaveLength(1);
  });
});
