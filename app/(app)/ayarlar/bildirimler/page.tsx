import type { Metadata } from "next";
import { Suspense } from "react";
import { NotifyForm } from "@/components/settings/notify-form";
import { PushSettings } from "@/components/settings/push-settings";
import { SettingsHeader, SettingsSkeleton } from "@/components/settings/settings-header";
import { requireMember } from "@/lib/dal";
import { db } from "@/lib/db/client";
import { pushPublicKey } from "@/lib/push/send";
import { countUserSubscriptions } from "@/lib/services/push";

export const metadata: Metadata = { title: "Bildirimler" };

export default function NotificationSettingsPage() {
  return (
    <>
      <SettingsHeader title="Bildirimler" description="E-posta uyarıları, haftalık özet ve anlık bildirimler için kişisel tercihleriniz." />
      <Suspense fallback={<SettingsSkeleton rows={5} />}>
        <Notifications />
      </Suspense>
    </>
  );
}

async function Notifications() {
  const ctx = await requireMember("/ayarlar/bildirimler");
  const devices = await countUserSubscriptions(db, ctx.user.id);
  return (
    <>
      <NotifyForm
        key={ctx.householdId}
        householdId={ctx.householdId}
        householdName={ctx.household.name}
        email={ctx.user.email}
        initial={ctx.notify}
      >
        <PushSettings householdId={ctx.householdId} publicKey={pushPublicKey()} devices={devices} />
      </NotifyForm>
    </>
  );
}
