import { Activity, AlertTriangle, ArrowRight, CalendarClock, ListChecks, ScanLine, Search, Snowflake, Sun, Upload, Wrench } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { DateBadge } from "@/components/app/date-badge";
import { InstallCard } from "@/components/app/install-card";
import { LogoMark } from "@/components/app/logo";
import { ProgressBar, ScoreRing } from "@/components/app/score";
import { AlertItem, type AlertItemData } from "@/components/dashboard/alert-item";
import { AppBadge } from "@/components/app/app-badge";
import { badgeCount } from "@/lib/alerts/badge";
import { alertLink, alertWeather } from "@/components/dashboard/alert-link";
import { AutonomyCard } from "@/components/dashboard/autonomy-card";
import { EmergencyCard } from "@/components/dashboard/emergency-card";
import { EmergencyWarmup } from "@/components/dashboard/emergency-warmup";
import { QuickAdd } from "@/components/dashboard/quick-add";
import { RecipeSuggestions } from "@/components/dashboard/recipe-suggestions";
import { SetupChecklist } from "@/components/dashboard/setup-checklist";
import { ExpiryTimeline, Sparkline, SpendingBars } from "@/components/dashboard/charts";
import { CheckDoneButton } from "@/components/inventory/lot-actions";
import { AddGapsButton } from "@/components/plan/plan-bulk";
import { Button } from "@/components/ui/button";
import { aiEnabled } from "@/lib/ai/quota";
import type { SeasonPayload } from "@/lib/alerts";
import { canWrite, requireMember } from "@/lib/dal";
import { formatDateTr, todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { DISCLAIMER, formatNumber, seasonLabel } from "@/lib/i18n/tr";
import { gapToListInput } from "@/lib/list-input";
import { isFamilyCardEmpty } from "@/lib/family-card/types";
import { ensureEvaluatedToday } from "@/lib/services/alerts";
import { getAutonomy } from "@/lib/services/autonomy";
import { getDashboard } from "@/lib/services/dashboard";
import { getFamilyCard } from "@/lib/services/family-card";
import { listLocations } from "@/lib/services/inventory";
import { suggestRecipes } from "@/lib/services/recipes";
import { applyRotationAutopilot } from "@/lib/services/rotation-autopilot";
import { getSetupState } from "@/lib/services/setup";

export const metadata: Metadata = { title: "Pano" };

function Card({ title, icon, children, action, id }: { title: string; icon: ReactNode; children: ReactNode; action?: ReactNode; id?: string }) {
  return (
    <section id={id} className="space-y-3 rounded-2xl border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold">
          {icon}
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export default async function DashboardPage() {
  const ctx = await requireMember("/pano");
  const today = todayInTz(ctx.household.timezone);
  await ensureEvaluatedToday(db, ctx.householdId, ctx.household.lastEvaluatedOn, today);
  const writable = canWrite(ctx.role);
  // Döner kiler otomatik pilotu: yeni ayın ilk açılışında o ayın yenileme miktarları listeye (yalnızca düzenleyiciler)
  const autopilot = writable
    ? await applyRotationAutopilot(db, ctx.householdId, ctx.user.id, today).catch((err: unknown) => {
        console.error("[pano] döner kiler otomatik pilotu", err);
        return null;
      })
    : null;
  const d = await getDashboard(db, ctx.householdId, today);
  const [autonomy, familyCard, recipes, locations, setup] = await Promise.all([
    getAutonomy(db, d.model, today),
    getFamilyCard(db, ctx.householdId),
    suggestRecipes(db, ctx.householdId, today, { limit: 2 }),
    writable ? listLocations(db, ctx.householdId) : [],
    writable ? getSetupState(db, ctx.householdId, ctx.user.id) : null,
  ]);
  const seasonAlert = d.alerts.find((a) => a.rule === "SEASON_WINTER" || a.rule === "SEASON_SUMMER");
  const seasonPayload = seasonAlert?.payload as (SeasonPayload & { message?: string }) | undefined;
  // Stok uyarıları "Kritik eksikler" kartında ve plan sayfasında zaten görünüyor; listede yalnızca sayısı.
  const STOCK_RULES = new Set(["MISSING_CRITICAL", "BELOW_TARGET"]);
  const stockAlertCount = d.alerts.filter((a) => STOCK_RULES.has(a.rule)).length;
  // Yakın deprem: en üstte ayrı şerit (en yenisi; uyarılar listesinde de görünür)
  const quakeAlert = d.alerts
    .filter((a) => a.rule === "QUAKE_NEARBY")
    .sort((x, y) => String((y.payload as { occurredAt?: string }).occurredAt).localeCompare(String((x.payload as { occurredAt?: string }).occurredAt)))[0];
  const otherAlerts = d.alerts.filter((a) => a !== seasonAlert && !STOCK_RULES.has(a.rule));
  const alertItems: AlertItemData[] = otherAlerts.slice(0, 8).map((a) => {
    const link = alertLink(a);
    return {
      id: a.id,
      title: a.title,
      message: typeof a.payload.message === "string" ? a.payload.message : null,
      severity: a.severity,
      href: link.href,
      hrefLabel: link.label,
      weather: alertWeather(a),
    };
  });
  const ps = d.primaryStock;
  const SeasonIcon = (seasonPayload?.season ?? d.season.next) === "winter" ? Snowflake : Sun;

  return (
    <div className="space-y-5">
      <header className="flex items-center gap-3">
        <LogoMark className="h-12 w-auto" />
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold tracking-tight">{d.model.household.name}</h1>
          <p className="text-sm text-muted-foreground">
            {formatDateTr(today)} · {d.model.people.length} kişi · {d.lotCount} lot
          </p>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Link
            href="/ara"
            aria-label="Ara"
            className="flex size-12 items-center justify-center rounded-2xl border bg-card text-foreground transition-colors hover:bg-muted"
            data-testid="search-link"
          >
            <Search className="size-5" aria-hidden />
          </Link>
          {writable ? <QuickAdd locations={locations.map((l) => ({ id: l.id, name: l.name }))} aiLabel={aiEnabled()} /> : null}
          <AppBadge count={badgeCount(d.alerts)} />
        </div>
      </header>

      {quakeAlert ? (
        <Link
          href={alertLink(quakeAlert).href ?? "/deprem"}
          className="flex min-h-16 items-center gap-3 rounded-2xl border-2 border-destructive/50 bg-destructive/10 p-4 hover:bg-destructive/15"
          data-testid="quake-banner"
        >
          <Activity className="size-6 shrink-0 text-destructive" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{quakeAlert.title}</span>
            <span className="block text-sm text-muted-foreground">Herkes iyi mi? Durumunuzu bildirin, gaz ve su kontrolü listesini açın.</span>
          </span>
          <ArrowRight className="size-5 shrink-0" aria-hidden />
        </Link>
      ) : null}

      {/* Yeni hane: "İlk adımlar" kartı (stok girişi ilk adım). Kart kapatıldıysa ya da izleyiciyse ve henüz stok
          yoksa stok kartı skorların ve "0 gün" uyarısının üstünde durur. */}
      {setup?.visible ? (
        <SetupChecklist state={setup} />
      ) : d.lotCount === 0 ? (
        <section className="space-y-3 rounded-2xl border border-primary/40 bg-primary/10 p-4" data-testid="stock-intro">
          <h2 className="font-semibold">Stoğunuzu girin</h2>
          <p className="text-sm">
            Skor, elinizdeki ürünlerle hedefler karşılaştırılarak hesaplanır. Evde dolaşırken tur modunu kullanın ya da mevcut tablonuzu içe aktarın.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button asChild className="h-12">
              <Link href="/tur">
                <ScanLine /> Tura başla
              </Link>
            </Button>
            <Button asChild variant="outline" className="h-12">
              <Link href="/ayarlar/aktar">
                <Upload /> İçe aktar
              </Link>
            </Button>
          </div>
        </section>
      ) : null}

      {ps ? (
        <section className="kiler-hero space-y-3 rounded-2xl border p-4 shadow-sm" aria-label="Hazırlık skoru">
          <div className="flex items-center justify-around">
            <ScoreRing value={ps.score.score} label="Hazırlık" />
            <ScoreRing value={ps.score.criticalScore} label="Yalnızca Kritik" />
          </div>
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="text-foreground/75">{ps.plan.name}</span>
            <Sparkline values={d.history.map((h) => h.score)} />
            <Link href={`/plan?plan=${ps.plan.id}`} className="inline-flex min-h-11 items-center gap-1 font-medium text-primary">
              Plan <ArrowRight className="size-4" />
            </Link>
          </div>
          {d.otherStocks.map((s) => (
            <Link key={s.plan.id} href={`/plan?plan=${s.plan.id}`} className="block min-h-11 space-y-1 rounded-lg p-1.5 hover:bg-muted">
              <div className="flex justify-between text-sm">
                <span>{s.plan.name}</span>
                <span className="tabular-nums">%{Math.round(s.score.score * 100)}</span>
              </div>
              <ProgressBar value={s.score.score} />
            </Link>
          ))}
        </section>
      ) : null}

      {autopilot && (autopilot.added > 0 || autopilot.updated > 0) ? (
        <p role="status" className="rounded-xl border bg-muted p-3 text-sm">
          Döner kiler: bu ayın yenileme miktarları alışveriş listesine eklendi ({autopilot.added + autopilot.updated} kalem).{" "}
          <Link href="/liste" className="font-medium text-primary underline-offset-2 hover:underline">
            Listeye git
          </Link>
        </p>
      ) : null}

      <AutonomyCard rows={autonomy} />

      <EmergencyCard cardFilled={!isFamilyCardEmpty(familyCard)} />
      <EmergencyWarmup householdId={ctx.householdId} userId={ctx.user.id} />
      <InstallCard placement="pano" />


      <h2 className="pt-1 text-lg font-semibold">Bu hafta</h2>

      <Card
        title="Tarihi yaklaşanlar"
        icon={<CalendarClock className="size-5 text-warning" />}
        action={
          d.expiring.length > 5 ? (
            <Link href="/envanter?tarih=soon" className="inline-flex min-h-11 items-center text-sm font-medium text-primary">
              Tümü ({d.expiring.length})
            </Link>
          ) : null
        }
      >
        {d.expiring.length === 0 && d.expired.length === 0 ? (
          <p className="text-sm text-muted-foreground">Önümüzdeki 30 günde tarihi dolan ürün yok.</p>
        ) : (
          <ul className="divide-y">
            {[...d.expired.slice(0, 3), ...d.expiring.slice(0, 5)].map((l) => (
              <li key={l.id}>
                <Link href={`/envanter/${l.id}`} className="flex min-h-12 items-center justify-between gap-2 py-2">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{l.title}</span>
                    <span className="block text-xs text-muted-foreground">
                      {formatNumber(l.quantity, 2)} {l.unit}
                      {l.locationName ? ` · ${l.locationName}` : ""}
                    </span>
                  </span>
                  <DateBadge status={l.dateStatus} iso={l.expiry} precision={l.datePrecision} dateType={l.dateType} daysLeft={l.daysLeft} />
                </Link>
              </li>
            ))}
          </ul>
        )}
        {d.expired.length > 3 ? (
          <Link href="/envanter?tarih=expired" className="inline-flex min-h-11 items-center text-sm font-medium text-destructive">
            Tarihi geçmiş {d.expired.length} lot var →
          </Link>
        ) : null}
      </Card>

      <RecipeSuggestions recipes={recipes} />

      <Card title="Kontroller" icon={<Wrench className="size-5" />} id="kontroller">
        {d.checks.length === 0 ? (
          <p className="text-sm text-muted-foreground">Bu hafta zamanı gelen kontrol yok.</p>
        ) : (
          <ul className="space-y-2">
            {d.checks.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2 rounded-xl border p-3">
                <div className="min-w-0 text-sm">
                  <div className="font-medium">
                    {c.label}
                    {c.subject ? `: ${c.subject}` : ""}
                  </div>
                  <div className={c.overdue ? "text-destructive" : "text-muted-foreground"}>
                    {c.overdue ? "Gecikti · " : ""}
                    {formatDateTr(c.nextDueOn)}
                  </div>
                </div>
                {c.kind === "drill" ? (
                  <Button asChild size="sm" variant="outline" className="h-11 shrink-0">
                    <Link href="/tatbikat">Başlat</Link>
                  </Button>
                ) : writable ? (
                  <CheckDoneButton checkId={c.id} />
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card
        title="Kritik eksikler"
        icon={<AlertTriangle className="size-5 text-destructive" />}
        action={
          d.criticalGaps.length ? (
            <Link href={`/plan?plan=${ps?.plan.id ?? ""}&goster=kritik`} className="inline-flex min-h-11 items-center text-sm font-medium text-primary">
              Tümü ({d.criticalGaps.length})
            </Link>
          ) : null
        }
      >
        {d.criticalGaps.length === 0 ? (
          <p className="text-sm text-muted-foreground">{ps ? "Kritik kalemlerin hepsi tamam." : "Henüz plan yok."}</p>
        ) : (
          <>
            <ul className="space-y-2">
              {d.criticalGaps.slice(0, 5).map((g) => (
                <li key={g.catalogItemId} className="space-y-1">
                  <div className="flex justify-between gap-2 text-sm">
                    <span className="font-medium">{g.name}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      eksik {formatNumber(g.gap, 2)} {g.unit}
                    </span>
                  </div>
                  <ProgressBar value={g.ratio} />
                </li>
              ))}
            </ul>
            {writable ? (
              <AddGapsButton
                label="Kritik eksikleri listeye ekle"
                items={d.criticalGaps.filter((g) => g.buyable).map((g) => gapToListInput(g))}
              />
            ) : null}
          </>
        )}
      </Card>

      <Card title={seasonPayload ? (seasonAlert?.title ?? "Mevsim") : `Mevsim: ${seasonLabel[d.season.current]}`} icon={<SeasonIcon className="size-5" />}>
        {seasonPayload ? (
          <div className="space-y-2 text-sm">
            {seasonPayload.message ? <p className="whitespace-pre-line text-muted-foreground">{seasonPayload.message}</p> : null}
            {seasonPayload.checklist?.length ? (
              <ul className="space-y-1">
                {seasonPayload.checklist.map((c) => (
                  <li key={c.key} className="flex gap-2">
                    <ListChecks className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    <span>{c.text}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {seasonPayload.items?.length ? (
              <div>
                <div className="font-medium">Riskli konumdaki ürünler</div>
                <ul className="mt-1 space-y-1">
                  {seasonPayload.items.slice(0, 6).map((i) => (
                    <li key={i.lot.lotId}>
                      <Link href={`/envanter/${i.lot.lotId}`} className="inline-flex min-h-11 items-center underline-offset-2 hover:underline">
                        {i.lot.line}
                      </Link>
                      <span className="block text-xs text-muted-foreground">{i.risks.map((r) => r.message).join(" ")}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {seasonPayload.unknownLocations?.length ? (
              <ul className="space-y-1">
                {seasonPayload.unknownLocations.map((u) => (
                  <li key={u.locationId} className="text-muted-foreground">
                    {u.message}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {seasonLabel[d.season.next]} hazırlığı {formatDateTr(d.season.nextDate)} tarihinde başlar ({d.season.daysToNext} gün sonra). Mevsim tarihlerini Ayarlar →
            Hane&apos;den değiştirebilirsiniz.
          </p>
        )}
      </Card>

      {alertItems.length || stockAlertCount ? (
        <section className="space-y-2" aria-labelledby="uyarilar">
          <h2 id="uyarilar" className="text-lg font-semibold">
            Uyarılar <span className="text-sm font-normal text-muted-foreground">({otherAlerts.length + stockAlertCount})</span>
          </h2>
          {alertItems.length ? (
            <ul className="space-y-2">
              {alertItems.map((a) => (
                <AlertItem key={a.id} a={a} writable={writable} />
              ))}
            </ul>
          ) : null}
          {otherAlerts.length > alertItems.length ? (
            <Link href="/uyarilar" className="flex min-h-11 items-center justify-between rounded-xl border p-3 text-sm" data-testid="more-alerts">
              <span>ve {otherAlerts.length - alertItems.length} uyarı daha</span>
              <ArrowRight className="size-4" />
            </Link>
          ) : (
            <Link href="/uyarilar" className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary">
              Tüm uyarılar <ArrowRight className="size-4" />
            </Link>
          )}
          {stockAlertCount ? (
            <Link href={`/plan?plan=${ps?.plan.id ?? ""}&goster=eksik`} className="flex min-h-11 items-center justify-between rounded-xl border p-3 text-sm">
              <span>{stockAlertCount} kalem hedefin altında</span>
              <ArrowRight className="size-4" />
            </Link>
          ) : null}
        </section>
      ) : null}

      <Card title="Tarih çizelgesi (12 ay)" icon={<CalendarClock className="size-5" />}>
        <ExpiryTimeline months={d.months} />
      </Card>

      {d.spending.length ? (
        <Card title="Harcama (siparişler)" icon={<ListChecks className="size-5" />}>
          <SpendingBars rows={d.spending} total={d.spendTotal} />
        </Card>
      ) : null}

      <p className="text-xs text-muted-foreground">{DISCLAIMER}</p>
    </div>
  );
}
