import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { FamilyCardApp } from "@/components/aile-karti/family-card-app";
import { requireMember } from "@/lib/dal";
import { db } from "@/lib/db/client";
import { getFamilyCard, getQuakeContext } from "@/lib/services/family-card";

export const metadata: Metadata = { title: "Aile acil durum kartı" };

export default function FamilyCardPage() {
  return (
    <Suspense fallback={<PageSkeleton title="Aile acil durum kartı" />}>
      <FamilyCardLoader />
    </Suspense>
  );
}

/**
 * Sunucu kabuğu: üyeliği doğrular, kartı ve deprem hazırlığı bağlamını yükler. İstemci kartı cihaza (IndexedDB)
 * yazar; sayfa service worker'da önbelleğe alınır (app/sw.ts), bağlantı yokken de açılır.
 */
async function FamilyCardLoader() {
  const ctx = await requireMember("/aile-karti");
  const [card, quake] = await Promise.all([getFamilyCard(db, ctx.householdId), getQuakeContext(db, ctx.householdId)]);
  return (
    <FamilyCardApp
      key={ctx.householdId}
      householdId={ctx.householdId}
      householdName={ctx.household.name}
      userId={ctx.user.id}
      role={ctx.role}
      card={card}
      quake={quake}
      fetchedAt={new Date().toISOString()}
    />
  );
}
