import type { Metadata } from "next";
import { Suspense } from "react";
import { NotifyForm } from "@/components/settings/notify-form";
import { SettingsHeader, SettingsSkeleton } from "@/components/settings/settings-header";
import { requireMember } from "@/lib/dal";

export const metadata: Metadata = { title: "Bildirimler" };

export default function NotificationSettingsPage() {
  return (
    <>
      <SettingsHeader title="Bildirimler" description="E-posta uyarıları ve haftalık özet için kişisel tercihleriniz." />
      <Suspense fallback={<SettingsSkeleton rows={5} />}>
        <Notifications />
      </Suspense>
    </>
  );
}

async function Notifications() {
  const ctx = await requireMember("/ayarlar/bildirimler");
  return (
    <NotifyForm
      key={ctx.householdId}
      householdId={ctx.householdId}
      householdName={ctx.household.name}
      email={ctx.user.email}
      initial={ctx.notify}
    />
  );
}
