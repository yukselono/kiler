import { Activity, ExternalLink, MapPin } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { QuakeChecklist } from "@/components/quake/checklist";
import { QuakeCheckin } from "@/components/quake/checkin";
import { requireMember } from "@/lib/dal";
import { db } from "@/lib/db/client";
import { missingQuakeFacts, quakeSteps } from "@/lib/quake/checklist";
import { formatKm, formatMagnitude, formatQuakeTime, QUAKE_LIST_DAYS, QUAKE_LIST_KM, quakeTitle } from "@/lib/quake/felt";
import { getFamilyCard, getQuakeContext } from "@/lib/services/family-card";
import { quakePageData, type QuakeView } from "@/lib/services/quake";
import { formatNumber } from "@/lib/i18n/tr";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Deprem sonrası" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;

const sourceLink = {
  afad: { href: "https://deprem.afad.gov.tr/last-earthquakes", label: "AFAD son depremler" },
  emsc: { href: "https://www.emsc-csem.org/Earthquake_information/", label: "EMSC son depremler" },
} as const;

export default async function QuakePage({ searchParams }: PageProps<"/deprem">) {
  const ctx = await requireMember("/deprem");
  const sp = await searchParams;
  const tz = ctx.household.timezone;
  const [data, card, qctx] = await Promise.all([
    quakePageData(db, ctx.household, one(sp.d)),
    getFamilyCard(db, ctx.householdId),
    getQuakeContext(db, ctx.householdId),
  ]);
  const steps = quakeSteps(card, qctx.bagLocations);
  const missing = missingQuakeFacts(steps);
  const a = data.active;
  const me = data.members.find((m) => m.userId === ctx.user.id);
  const time = (q: QuakeView) => formatQuakeTime(q.occurredAt, tz);

  return (
    <div className="space-y-6">
      <PageHeader title="Deprem sonrası" description="Herkes iyi mi, gaz ve su kontrolü, artçılara hazırlık." />

      {!data.located ? (
        <div className="rounded-xl border p-4 text-sm" data-testid="quake-no-location">
          <p className="font-medium">Yakındaki depremleri bildirebilmek için hanenin ilini seçin.</p>
          <p className="mt-1 text-muted-foreground">Yalnızca il merkezi kullanılır; adresiniz istenmez.</p>
          <Link href="/ayarlar/hane" className="mt-2 inline-flex min-h-11 items-center font-medium text-primary underline-offset-2 hover:underline">
            Hane ayarları →
          </Link>
        </div>
      ) : a ? (
        <section
          className={cn("space-y-4 rounded-2xl border-2 p-4", a.felt ? "border-destructive/50 bg-destructive/5" : "border-border")}
          aria-labelledby="quake-title"
          data-testid="quake-active"
        >
          <div className="space-y-1">
            <h2 id="quake-title" className="flex items-center gap-2 text-xl font-semibold">
              <Activity className="size-5 text-destructive" aria-hidden /> {quakeTitle(a.magnitude, a.distanceKm)}
            </h2>
            <p className="text-sm">
              {a.place} · {time(a)}
              {a.depthKm != null ? ` · derinlik ${formatNumber(Math.round(a.depthKm), 0)} km` : ""}
            </p>
            <p className="text-xs text-muted-foreground">
              Uzaklık il merkezinize göredir.{" "}
              <a href={sourceLink[a.source].href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline">
                {sourceLink[a.source].label} <ExternalLink className="size-3" aria-hidden />
              </a>
            </p>
          </div>
          <div className="space-y-2">
            <h3 className="font-semibold">Durumunuz</h3>
            <QuakeCheckin quakeId={a.id} status={me?.status ?? null} />
          </div>
          <ul className="divide-y rounded-xl border bg-background" data-testid="quake-members">
            {data.members.map((m) => (
              <li key={m.userId} className="flex min-h-12 items-center justify-between gap-2 px-3 py-2 text-sm">
                <span className="truncate">
                  {m.label}
                  {m.userId === ctx.user.id ? <span className="text-muted-foreground"> (siz)</span> : null}
                </span>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
                    m.status === "safe" && "bg-success/15 text-success",
                    m.status === "help" && "bg-destructive/15 text-destructive",
                    !m.status && "bg-muted text-muted-foreground",
                  )}
                >
                  {m.status === "safe" ? "İyi" : m.status === "help" ? "Yardım istiyor" : "Haber yok"}
                  {m.at ? ` · ${m.at.toLocaleTimeString("tr-TR", { timeZone: tz, hour: "2-digit", minute: "2-digit" })}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <div className="rounded-xl border p-4 text-sm" data-testid="quake-calm">
          <p className="font-medium">Son 72 saatte ilinize yakın, hissedilecek büyüklükte deprem yok.</p>
          <p className="mt-1 text-muted-foreground">
            Olursa bildirim gelir (bildirim ayarlarından kapatılabilir). Bu liste her zaman burada; tatbikatta da kullanabilirsiniz.
          </p>
        </div>
      )}

      <section className="space-y-2" aria-labelledby="checklist-title">
        <h2 id="checklist-title" className="text-lg font-semibold">
          Kontrol listesi
        </h2>
        <QuakeChecklist steps={steps} storageKey={`kiler-deprem-${ctx.householdId.slice(0, 8)}-${a?.id ?? "genel"}`} />
        {missing.length ? (
          <p className="text-sm text-muted-foreground">
            Aile kartında eksik: {missing.join(", ").toLocaleLowerCase("tr")}.{" "}
            <Link href="/aile-karti" className="font-medium text-primary underline-offset-2 hover:underline">
              Aile kartını tamamlayın
            </Link>
          </p>
        ) : null}
      </section>

      {data.located ? (
        <section className="space-y-2" aria-labelledby="recent-title">
          <h2 id="recent-title" className="text-lg font-semibold">
            Son depremler
          </h2>
          <p className="text-sm text-muted-foreground">
            Son {QUAKE_LIST_DAYS} gün, il merkezinize {formatNumber(QUAKE_LIST_KM, 0)} km içinde, M4 ve üstü.
          </p>
          {data.recent.length ? (
            <ul className="space-y-1.5" data-testid="quake-recent">
              {data.recent.map((q) => (
                <li key={q.id}>
                  <Link
                    href={`/deprem?d=${encodeURIComponent(q.id)}`}
                    className={cn(
                      "flex min-h-14 items-center gap-3 rounded-xl border px-3 py-2 hover:bg-muted/60",
                      q.felt && "border-destructive/40",
                      a?.id === q.id && "bg-muted",
                    )}
                  >
                    <span
                      className={cn(
                        "flex size-11 shrink-0 items-center justify-center rounded-lg text-sm font-semibold tabular-nums",
                        q.felt ? "bg-destructive/15 text-destructive" : "bg-muted",
                      )}
                    >
                      {formatMagnitude(q.magnitude)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{q.place}</span>
                      <span className="flex items-center gap-1 text-xs text-muted-foreground">
                        <MapPin className="size-3" aria-hidden /> {formatKm(q.distanceKm)} · {time(q)}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-xl border p-3 text-sm text-muted-foreground">Bu aralıkta kayıtlı deprem yok.</p>
          )}
        </section>
      ) : null}

      <p className="text-xs text-muted-foreground">
        Veriler AFAD&apos;dan (ulaşılamazsa EMSC&apos;den) yaklaşık 15–30 dakikada bir alınır; resmî uyarı ve duyuruların yerine geçmez.
        İstekte hanenize ait hiçbir bilgi gönderilmez.
      </p>
    </div>
  );
}
