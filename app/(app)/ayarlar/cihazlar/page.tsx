import type { Metadata } from "next";
import { Suspense } from "react";
import { type DefaultDeviceRow, DeviceManager } from "@/components/settings/device-manager";
import { ReadonlyNotice, SettingsHeader, SettingsSkeleton } from "@/components/settings/settings-header";
import { canWrite, requireMember } from "@/lib/dal";
import { ageInYears, todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { mergeParams } from "@/lib/engine/params";
import { ADULT_MIN_YEARS, listDevices, listPeople } from "@/lib/services/settings";

export const metadata: Metadata = { title: "Pilli cihazlar" };

export default function DevicesSettingsPage() {
  return (
    <>
      <SettingsHeader
        title="Pilli cihazlar"
        description="Kesintide kullanacağınız fener, kafa lambası, radyo gibi cihazlar; AA ve AAA pil hedefi bunlara göre hesaplanır."
      />
      <Suspense fallback={<SettingsSkeleton />}>
        <Devices />
      </Suspense>
    </>
  );
}

async function Devices() {
  const ctx = await requireMember("/ayarlar/cihazlar");
  const [devices, people] = await Promise.all([listDevices(db, ctx.householdId), listPeople(db, ctx.householdId)]);
  const today = todayInTz(ctx.household.timezone);
  const adults = people.filter((p) => ageInYears(p.birthDate, today) >= ADULT_MIN_YEARS).length;
  const params = mergeParams(ctx.household.params);
  const defaults: DefaultDeviceRow[] = params.energy.defaultDevices.map((d) => ({
    name: d.name,
    batteryType: d.batteryType,
    batteryCount: d.batteryCount,
    runtimeHours: d.runtimeHours,
    dailyUseHours: d.dailyUseHours,
    count: d.per === "adult" ? adults : d.per,
    perAdult: d.per === "adult",
  }));
  const writable = canWrite(ctx.role);
  return (
    <>
      {writable ? null : <ReadonlyNotice />}
      <DeviceManager
        key={ctx.householdId}
        householdId={ctx.householdId}
        writable={writable}
        defaults={defaults}
        devices={devices.map((d) => ({
          id: d.id,
          name: d.name,
          batteryType: d.batteryType,
          batteryCount: d.batteryCount,
          runtimeHours: d.runtimeHours,
          dailyUseHours: d.dailyUseHours,
        }))}
      />
    </>
  );
}
