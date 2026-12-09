/**
 * Hane bilgileri sayfasındaki "Kamp ocağı valf tipi" bölümü (sunucu): katalog varsayılanını okuyup formu gösterir.
 */
import "server-only";
import { and, eq, isNull, or } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { catalogItem, type Household } from "@/lib/db/schema";
import { STOVE_RULE } from "@/lib/engine/valve";
import { StoveValveForm } from "./stove-valve-form";

export async function StoveValveSection({ household, writable }: { household: Household; writable: boolean }) {
  const stoves = await db
    .select({ valveType: catalogItem.valveType, householdId: catalogItem.householdId })
    .from(catalogItem)
    .where(
      and(
        eq(catalogItem.ruleKey, STOVE_RULE),
        or(isNull(catalogItem.householdId), eq(catalogItem.householdId, household.id)),
      ),
    );
  // Hanenin kendi kalemi varsa o, yoksa genel katalog
  const own = stoves.find((s) => s.householdId && s.valveType);
  const catalogDefault = (own ?? stoves.find((s) => s.valveType))?.valveType ?? null;
  return (
    <StoveValveForm
      householdId={household.id}
      initial={household.stoveValveType}
      catalogDefault={catalogDefault}
      writable={writable}
    />
  );
}
