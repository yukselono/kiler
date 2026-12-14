import type { Metadata } from "next";
import { Suspense } from "react";
import { DrillApp } from "@/components/drill/drill-app";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { canWrite, requireMember } from "@/lib/dal";
import { db } from "@/lib/db/client";
import { drillSteps } from "@/lib/drill/steps";
import { drillOverview } from "@/lib/services/drill";
import { getFamilyCard, getQuakeContext } from "@/lib/services/family-card";

export const metadata: Metadata = { title: "Aile tatbikatı" };

export default function DrillPage() {
  return (
    <Suspense fallback={<PageSkeleton title="Aile tatbikatı" />}>
      <DrillLoader />
    </Suspense>
  );
}

/** Adımlar aile kartından ve çantanın konumundan doldurulur (lib/drill/steps.ts). */
async function DrillLoader() {
  const ctx = await requireMember("/tatbikat");
  const [card, quake, overview] = await Promise.all([
    getFamilyCard(db, ctx.householdId),
    getQuakeContext(db, ctx.householdId),
    drillOverview(db, ctx.householdId),
  ]);
  return (
    <DrillApp
      key={ctx.householdId}
      steps={drillSteps(card, quake)}
      history={overview.history.map((h) => ({
        id: h.id,
        doneOn: h.doneOn,
        durationSec: h.durationSec,
        participants: h.participants,
        note: h.note,
      }))}
      nextDueOn={overview.nextDueOn}
      writable={canWrite(ctx.role)}
    />
  );
}
