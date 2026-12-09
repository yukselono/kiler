import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { ConsumeApp } from "@/components/tuket/consume-app";
import { requireMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";

export const metadata: Metadata = { title: "Tüket" };

export default function ConsumePage() {
  return (
    <Suspense fallback={<PageSkeleton title="Tüket" />}>
      <ConsumeLoader />
    </Suspense>
  );
}

/** Sunucu kabuğu (tur modu gibi): yalnızca üyelik; lotlar cihazdaki depodan okunur, kuyrukla eşitlenir. */
async function ConsumeLoader() {
  const ctx = await requireMember("/tuket");
  return (
    <ConsumeApp
      householdId={ctx.householdId}
      userId={ctx.user.id}
      role={ctx.role}
      today={todayInTz(ctx.household.timezone)}
      timezone={ctx.household.timezone}
    />
  );
}
