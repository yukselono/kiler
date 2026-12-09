import type { Metadata } from "next";
import { Suspense } from "react";
import { CalendarFeedManager } from "@/components/settings/calendar-feed";
import { SettingsHeader, SettingsSkeleton } from "@/components/settings/settings-header";
import { requireMember } from "@/lib/dal";
import { db } from "@/lib/db/client";
import { getFeedStatus } from "@/lib/services/calendar";

export const metadata: Metadata = { title: "Takvim bağlantısı" };

export default function CalendarSettingsPage() {
  return (
    <>
      <SettingsHeader
        title="Takvim bağlantısı"
        description="Son tarihleri, kontrolleri, mevsim geçişlerini, sipariş teslimlerini ve çocukların yaş dönümlerini telefonunuzun takvimine ekleyin."
      />
      <Suspense fallback={<SettingsSkeleton rows={2} />}>
        <CalendarFeed />
      </Suspense>
    </>
  );
}

async function CalendarFeed() {
  const ctx = await requireMember("/ayarlar/takvim");
  const status = await getFeedStatus(db, ctx.user.id);
  return (
    <CalendarFeedManager
      status={
        status
          ? {
              rotatedAt: status.rotatedAt.toISOString(),
              lastAccessedAt: status.lastAccessedAt?.toISOString() ?? null,
            }
          : null
      }
    />
  );
}
