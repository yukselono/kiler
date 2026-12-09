import type { Metadata } from "next";
import { Suspense } from "react";
import { ParamsEditor } from "@/components/settings/params-editor";
import { ReadonlyNotice, SettingsHeader, SettingsSkeleton } from "@/components/settings/settings-header";
import { canWrite, requireMember } from "@/lib/dal";

export const metadata: Metadata = { title: "Katsayılar" };

export default function ParamsSettingsPage() {
  return (
    <>
      <SettingsHeader
        title="Katsayılar"
        description="Su, gıda, hijyen, enerji ve uyarı hesaplarında kullanılan değerler. Tüm değerler yaklaşıktır."
      />
      <Suspense fallback={<SettingsSkeleton rows={6} />}>
        <Params />
      </Suspense>
    </>
  );
}

async function Params() {
  const ctx = await requireMember("/ayarlar/katsayilar");
  const writable = canWrite(ctx.role);
  const overrides = ctx.household.params ?? {};
  return (
    <>
      {writable ? null : <ReadonlyNotice />}
      <ParamsEditor
        // Kayıttan sonra (ya da hane değişince) düzenleyici yeni değerlerle baştan kurulur
        key={`${ctx.householdId}:${JSON.stringify(overrides)}`}
        householdId={ctx.householdId}
        overrides={overrides}
        writable={writable}
      />
    </>
  );
}
