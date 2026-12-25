import { ArrowLeft, BellRing } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { AcknowledgeAll } from "@/components/dashboard/acknowledge-all";
import { AlertItem } from "@/components/dashboard/alert-item";
import { alertLink, alertMessage, alertWeather } from "@/components/dashboard/alert-link";
import { SEVERITY_ICON } from "@/components/dashboard/severity-icon";
import { Button } from "@/components/ui/button";
import { canWrite, requireMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { severityLabel } from "@/lib/i18n/tr";
import { listAlertGroups } from "@/lib/services/alert-list";
import { ensureEvaluatedToday } from "@/lib/services/alerts";

export const metadata: Metadata = { title: "Uyarılar" };

export default async function AlertsPage() {
  const ctx = await requireMember("/uyarilar");
  const today = todayInTz(ctx.household.timezone);
  await ensureEvaluatedToday(db, ctx.householdId, ctx.household.lastEvaluatedOn, today);
  const writable = canWrite(ctx.role);
  const { groups, activeCount, snoozedCount } = await listAlertGroups(db, ctx.householdId, { timezone: ctx.household.timezone });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Uyarılar"
        description={
          activeCount || snoozedCount
            ? `${activeCount} açık${snoozedCount ? ` · ${snoozedCount} ertelenmiş` : ""}. "Gördüm" uyarıyı durum değişene kadar kapatır.`
            : undefined
        }
        action={
          <Button asChild variant="ghost" className="h-11 px-2">
            <Link href="/pano">
              <ArrowLeft /> Pano
            </Link>
          </Button>
        }
      />

      {writable ? <AcknowledgeAll ids={groups.flatMap((g) => g.alerts.filter((a) => !a.snoozedUntilIso).map((a) => a.id))} /> : null}

      {groups.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed p-8 text-center">
          <BellRing className="size-8 text-muted-foreground" aria-hidden />
          <p className="font-medium">Açık uyarı yok.</p>
          <p className="text-sm text-muted-foreground">Yeni bir durum olduğunda burada ve e-postada görünür.</p>
        </div>
      ) : (
        groups.map((g) => {
          const Icon = SEVERITY_ICON[g.severity];
          return (
            <section key={g.severity} className="space-y-2" aria-labelledby={`sev-${g.severity}`}>
              <h2 id={`sev-${g.severity}`} className="flex items-center gap-2 text-lg font-semibold">
                <Icon className="size-5" aria-hidden />
                {severityLabel[g.severity]}
                <span className="text-sm font-normal text-muted-foreground">({g.alerts.length})</span>
              </h2>
              <ul className="space-y-2">
                {g.alerts.map((a) => {
                  const link = alertLink(a);
                  return (
                    <AlertItem
                      key={a.id}
                      writable={writable}
                      a={{
                        id: a.id,
                        title: a.title,
                        message: alertMessage(a),
                        severity: a.severity,
                        href: link.href,
                        hrefLabel: link.label,
                        snoozedUntil: a.snoozedUntilIso,
                        weather: alertWeather(a),
                      }}
                    />
                  );
                })}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}
