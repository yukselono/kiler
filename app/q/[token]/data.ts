/**
 * Konum etiketi (QR) çözümlemesi — yalnızca sunucu. Belirteç, oturum açmış kullanıcının üye olduğu
 * hanelerin konumlarında aranır; başka hanelerin konumları hiçbir zaman eşleşmez (belirteç tek başına
 * veri göstermez, SPEC §16).
 */
import "server-only";
import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { isLabelToken } from "@/lib/barcode/label";
import { getMemberships, HOUSEHOLD_COOKIE } from "@/lib/dal";
import { db } from "@/lib/db/client";
import { household, location, membership } from "@/lib/db/schema";

export interface LabelMatch {
  locationId: string;
  locationName: string;
  householdId: string;
  householdName: string;
}

export async function findLabelForUser(userId: string, token: string): Promise<LabelMatch | null> {
  if (!isLabelToken(token)) return null;
  const [row] = await db
    .select({
      locationId: location.id,
      locationName: location.name,
      householdId: location.householdId,
      householdName: household.name,
    })
    .from(location)
    .innerJoin(membership, and(eq(membership.householdId, location.householdId), eq(membership.userId, userId)))
    .innerJoin(household, eq(household.id, location.householdId))
    .where(eq(location.qrToken, token))
    .limit(1);
  return row ?? null;
}

/** Kullanıcının etkin hanesi (lib/dal.ts ile aynı kural: çerezdeki, yoksa ilk üyelik). */
export async function activeHouseholdId(userId: string): Promise<string | null> {
  const rows = await getMemberships(userId);
  if (rows.length === 0) return null;
  const preferred = (await cookies()).get(HOUSEHOLD_COOKIE)?.value;
  return (rows.find((r) => r.household.id === preferred) ?? rows[0]).household.id;
}
