import type { Metadata } from "next";
import { Suspense } from "react";
import { HouseholdForm } from "@/components/settings/household-form";
import { ReadonlyNotice, SettingsHeader, SettingsSkeleton } from "@/components/settings/settings-header";
import { StoveValveSection } from "@/components/settings/stove-valve-section";
import { canWrite, requireMember } from "@/lib/dal";
import { DEFAULT_SUMMER_START, DEFAULT_WINTER_START, parseMonthDay } from "@/lib/services/settings";

export const metadata: Metadata = { title: "Hane bilgileri" };

export default function HouseholdSettingsPage() {
  return (
    <>
      <SettingsHeader title="Hane bilgileri" description="Değişiklikler kaydedilince öneriler yeniden hesaplanır." />
      <Suspense fallback={<SettingsSkeleton rows={5} />}>
        <HouseholdSettings />
      </Suspense>
    </>
  );
}

async function HouseholdSettings() {
  const ctx = await requireMember("/ayarlar/hane");
  const h = ctx.household;
  const writable = canWrite(ctx.role);
  return (
    <>
      {writable ? null : <ReadonlyNotice />}
      <HouseholdForm
        // Hane değişince form sıfırlansın
        key={h.id}
        writable={writable}
        initial={{
          householdId: h.id,
          name: h.name,
          country: h.country,
          city: h.city ?? "",
          district: h.district ?? "",
          home: {
            floor: h.floor,
            hasBoosterPump: h.hasBoosterPump,
            heating: h.heating,
            cooking: h.cooking,
            balcony: h.balcony,
            hasCar: h.hasCar,
          },
          winterStart: parseMonthDay(h.seasonWinterStart, DEFAULT_WINTER_START),
          summerStart: parseMonthDay(h.seasonSummerStart, DEFAULT_SUMMER_START),
        }}
      >
        <StoveValveSection household={h} writable={writable} />
      </HouseholdForm>
    </>
  );
}
