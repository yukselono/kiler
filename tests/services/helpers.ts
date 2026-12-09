/** Servis testleri için ortak yardımcılar: karşılama girdisi, katalog kalemi arama. */
import { eq } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { type OnboardingInput, onboardingSchema } from "@/lib/schemas";
import { createHousehold } from "@/lib/services/household";

export const TODAY = "2026-12-09";

/** İki yetişkin, bir çocuk, bir kedi, ısıtılan + ısıtılmayan iki konum, 14 günlük ev planı ve acil çanta. */
export function onboardingInput(over: Partial<OnboardingInput> = {}): OnboardingInput {
  return {
    name: "Yılmaz ailesi",
    city: "İzmir",
    people: [
      { key: "baba", nickname: "Baba", birthDate: "1985-04-01", sex: "male", activity: "moderate" },
      { key: "anne", nickname: "Anne", birthDate: "1988-09-01", sex: "female" },
      { key: "cocuk", nickname: "Deniz", birthDate: "2018-06-01" },
    ],
    pets: [{ name: "Pamuk", species: "kedi", weightKg: 4, foodGPerDay: 60, waterLPerDay: 0.2 }],
    home: { floor: "mid", hasBoosterPump: false, heating: "combi", cooking: "gas", balcony: "closed", hasCar: false },
    locations: [
      { name: "Kiler", heated: true },
      { name: "Balkon dolabı", heated: false },
    ],
    plan: { days: 14, outages: ["power", "water"] },
    createBagPlan: true,
    ...over,
  };
}

/** Karşılama sihirbazıyla aynı yol: şema → createHousehold. */
export async function onboard(db: Db, userId: string, over: Partial<OnboardingInput> = {}, today = TODAY) {
  return createHousehold(db, userId, onboardingSchema.parse(onboardingInput(over)), today);
}

export async function catalogId(db: Db, slug: string) {
  const [row] = await db.select({ id: schema.catalogItem.id }).from(schema.catalogItem).where(eq(schema.catalogItem.slug, slug));
  if (!row) throw new Error(`Katalogda yok: ${slug}`);
  return row.id;
}
