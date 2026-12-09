import type { Metadata } from "next";
import { Suspense } from "react";
import { type LocationRow, LocationManager } from "@/components/settings/location-manager";
import { ReadonlyNotice, SettingsHeader, SettingsSkeleton } from "@/components/settings/settings-header";
import { canWrite, requireMember } from "@/lib/dal";
import { db } from "@/lib/db/client";
import { listLocationsWithStats } from "@/lib/services/settings";

export const metadata: Metadata = { title: "Konumlar ve QR etiketleri" };

export default function LocationsSettingsPage() {
  return (
    <>
      <SettingsHeader
        title="Konumlar ve QR etiketleri"
        description="Ürünleri sakladığınız yerler, iklim özellikleri ve dolaplara yapıştırılacak QR etiketleri."
      />
      <Suspense fallback={<SettingsSkeleton rows={5} />}>
        <Locations />
      </Suspense>
    </>
  );
}

async function Locations() {
  const ctx = await requireMember("/ayarlar/konumlar");
  const rows = await listLocationsWithStats(db, ctx.householdId);
  const writable = canWrite(ctx.role);
  const locations: LocationRow[] = rows.map(({ location: l, activeLots, freezeTestPending }) => ({
    id: l.id,
    activeLots,
    freezeTestPending,
    form: {
      id: l.id,
      name: l.name,
      heated: l.heated,
      winterMinC: l.winterMinC,
      summerMaxC: l.summerMaxC,
      sunlight: l.sunlight,
      humidity: l.humidity,
      floorLevelOpen: l.floorLevelOpen,
      childLock: l.childLock,
      isHigh: l.isHigh,
    },
  }));
  return (
    <>
      {writable ? null : <ReadonlyNotice />}
      <LocationManager key={ctx.householdId} householdId={ctx.householdId} locations={locations} writable={writable} />
    </>
  );
}
