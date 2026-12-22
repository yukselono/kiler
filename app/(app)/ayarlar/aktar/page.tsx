import { asc, eq } from "drizzle-orm";
import { FileSpreadsheet, FileText } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { ImportWizard } from "@/components/import/import-wizard";
import { ReadonlyNotice, SettingsHeader, SettingsSkeleton, SectionTitle, settingsCard, settingsColumns, settingsEmpty } from "@/components/settings/settings-header";
import { cn } from "@/lib/utils";
import { canWrite, requireMember } from "@/lib/dal";
import { db } from "@/lib/db/client";
import { location, plan } from "@/lib/db/schema";

export const metadata: Metadata = { title: "İçe / dışa aktarma" };

export default function ImportExportPage() {
  return (
    <>
      <SettingsHeader
        title="İçe / dışa aktarma"
        description="Mevcut Google Sheets / Excel tablonuzu içe aktarın ya da verinizi aynı sütun düzeninde indirin."
      />
      <Suspense fallback={<SettingsSkeleton rows={4} />}>
        <ImportExport />
      </Suspense>
    </>
  );
}

async function ImportExport() {
  const ctx = await requireMember("/ayarlar/aktar");
  const writable = canWrite(ctx.role);
  const [plans, locations] = await Promise.all([
    db
      .select({ id: plan.id, name: plan.name, evacuation: plan.evacuation, active: plan.active })
      .from(plan)
      .where(eq(plan.householdId, ctx.householdId))
      .orderBy(asc(plan.evacuation), asc(plan.sort), asc(plan.createdAt)),
    db
      .select({ id: location.id, name: location.name })
      .from(location)
      .where(eq(location.householdId, ctx.householdId))
      .orderBy(asc(location.sort), asc(location.name)),
  ]);
  const homePlan = plans.find((p) => p.active && !p.evacuation) ?? plans.find((p) => !p.evacuation) ?? plans[0];

  return (
    <div className={settingsColumns}>
      <section aria-labelledby="export-heading">
        <SectionTitle id="export-heading">Verinizi indirin</SectionTitle>
        <div className={cn(settingsCard, "space-y-4")}>
          <p className="text-sm text-muted-foreground">
            Excel dosyasında Liste, Lotlar ve Siparişler sayfaları bulunur. Liste sayfası içe aktarmayla aynı sütun düzenindedir; yedek olarak
            saklayabilir, sonra yeniden içe aktarabilirsiniz.
            {homePlan ? ` Hedefler: ${homePlan.name}.` : ""}
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <a
              href={`/api/export?format=xlsx${homePlan ? `&plan=${homePlan.id}` : ""}`}
              download
              className="inline-flex h-12 items-center justify-center gap-2 rounded-lg bg-primary px-4 font-medium text-primary-foreground"
              data-testid="export-xlsx"
            >
              <FileSpreadsheet className="size-5" aria-hidden /> Excel (.xlsx)
            </a>
            <a
              href={`/api/export?format=csv${homePlan ? `&plan=${homePlan.id}` : ""}`}
              download
              className="inline-flex h-12 items-center justify-center gap-2 rounded-lg border px-4 font-medium"
            >
              <FileText className="size-5" aria-hidden /> CSV (yalnızca Liste)
            </a>
          </div>
          <p className="text-sm text-muted-foreground">
            Hesabınız, hane ayarları ve kişiler dahil tüm kişisel verileriniz için:{" "}
            <a href="/api/export/personal" download className="font-medium text-foreground underline underline-offset-4">
              Kişisel verilerim (JSON)
            </a>
            .
          </p>
        </div>
      </section>

      {writable ? (
        plans.length ? (
          <ImportWizard
            plans={plans.map((p) => ({ id: p.id, name: p.name }))}
            locations={locations}
            defaultPlanId={homePlan?.id ?? null}
          />
        ) : (
          <p className={cn(settingsEmpty, "mt-6")}>İçe aktarmak için önce bir plan oluşturun.</p>
        )
      ) : (
        <ReadonlyNotice>İzleyiciler içe aktarma yapamaz; verileri indirebilirsiniz.</ReadonlyNotice>
      )}
    </div>
  );
}
