import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { RotationAutopilotForm } from "@/components/settings/rotation-autopilot-form";
import { ReadonlyNotice, SettingsHeader, SettingsSkeleton, SectionTitle, settingsCard, settingsColumns } from "@/components/settings/settings-header";
import { cn } from "@/lib/utils";
import { canWrite, requireMember } from "@/lib/dal";
import { formatMonthLong } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { loadHouseholdModel, primaryPlan } from "@/lib/services/model";

export const metadata: Metadata = { title: "Döner kiler otomatik pilotu" };

export default function RotationAutopilotPage() {
  return (
    <>
      <SettingsHeader
        title="Döner kiler otomatik pilotu"
        description="Her ayın ilk açılışında, plandaki aylık yenileme miktarları alışveriş listesine kendiliğinden eklenir."
      />
      <Suspense fallback={<SettingsSkeleton rows={2} />}>
        <RotationAutopilot />
      </Suspense>
    </>
  );
}

async function RotationAutopilot() {
  const ctx = await requireMember("/ayarlar/donen-kiler");
  const model = await loadHouseholdModel(db, ctx.householdId);
  const plan = primaryPlan(model);
  const writable = canWrite(ctx.role);
  return (
    <>
      {!writable ? <ReadonlyNotice /> : null}
      <div className={settingsColumns}>
        <section aria-labelledby="pilot-durum">
          <SectionTitle id="pilot-durum">Durum</SectionTitle>
          <div className={settingsCard}>
            <RotationAutopilotForm
              key={ctx.householdId}
              householdId={ctx.householdId}
              initial={ctx.household.rotationAutopilot}
              writable={writable}
            />
          </div>
        </section>
        <section aria-labelledby="pilot-nasil">
          <SectionTitle id="pilot-nasil">Nasıl çalışır?</SectionTitle>
          <div className={cn(settingsCard, "space-y-3 text-sm text-muted-foreground")}>
            <p>
              Döner kiler: stoğu gündelik yemeklerde ilk giren ilk çıkar mantığıyla tüketip her ay bir miktar yenilersiniz; böylece hiçbir ürünün tarihi
              geçmez. Aylık miktarlar 30 gün ve üzeri ev planlarında hesaplanır.
            </p>
            <p>
              {plan ? (
                plan.days >= 30 ? (
                  <>
                    Kaynak plan: <span className="font-medium text-foreground">{plan.name}</span> ({plan.days} gün).{" "}
                    <Link href={`/plan?plan=${plan.id}`} className="font-medium text-primary underline-offset-2 hover:underline">
                      Döner kiler takvimini gör
                    </Link>
                  </>
                ) : (
                  <>
                    Ev planınız {plan.days} gün; döner kiler takvimi 30 gün ve üzeri planlarda oluşur. Otomatik pilot açık olsa da listeye bir şey eklenmez.
                  </>
                )
              ) : (
                "Henüz plan yok."
              )}
            </p>
            <p>
              Liste ya da pano yalnızca düzenleyici bir üye tarafından açıldığında eklenir; aynı ay iki kez eklenmez. Listede aynı kalem zaten varsa
              miktarı büyük olan kalır.
              {ctx.household.rotationAppliedMonth ? ` Son eklenen ay: ${formatMonthLong(ctx.household.rotationAppliedMonth)}.` : ""}
            </p>
          </div>
        </section>
      </div>
    </>
  );
}
