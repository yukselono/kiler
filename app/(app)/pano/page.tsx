import { Activity, ArrowRight, Bell, CalendarClock, ChefHat, Hourglass, IdCard, ListChecks, Printer, ReceiptText, ScanLine, Search, Settings, Snowflake, Sun, Upload } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AppBadge } from "@/components/app/app-badge";
import { InstallCard } from "@/components/app/install-card";
import { LogoMark } from "@/components/app/logo";
import { ProgressBar } from "@/components/app/score";
import { alertLink } from "@/components/dashboard/alert-link";
import { AutonomyDetails } from "@/components/dashboard/autonomy-card";
import { ExpiryTimeline, Sparkline, SpendingBars } from "@/components/dashboard/charts";
import { EmergencyWarmup } from "@/components/dashboard/emergency-warmup";
import { MoreDetails, MoreLink, MoreList } from "@/components/dashboard/more-list";
import { CardHead, headLink, PanoCard } from "@/components/dashboard/pano-card";
import { QuickAdd } from "@/components/dashboard/quick-add";
import { SetupChecklist } from "@/components/dashboard/setup-checklist";
import { SupplyHero } from "@/components/dashboard/supply-hero";
import { TodayCard } from "@/components/dashboard/today-card";
import { AddGapsButton } from "@/components/plan/plan-bulk";
import { Button } from "@/components/ui/button";
import { aiEnabled } from "@/lib/ai/quota";
import type { AlertRule, SeasonPayload } from "@/lib/alerts";
import { badgeCount } from "@/lib/alerts/badge";
import { canWrite, requireMember } from "@/lib/dal";
import { todoItems } from "@/lib/dashboard/today";
import { formatDateTr, formatLotDate, todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { isFamilyCardEmpty } from "@/lib/family-card/types";
import { DISCLAIMER, formatNumber, seasonLabel } from "@/lib/i18n/tr";
import { gapToListInput } from "@/lib/list-input";
import { ensureEvaluatedToday } from "@/lib/services/alerts";
import { getAutonomy } from "@/lib/services/autonomy";
import { getDashboard } from "@/lib/services/dashboard";
import { getFamilyCard } from "@/lib/services/family-card";
import { listLocations } from "@/lib/services/inventory";
import { suggestRecipes } from "@/lib/services/recipes";
import { applyRotationAutopilot } from "@/lib/services/rotation-autopilot";
import { getSetupState } from "@/lib/services/setup";

export const metadata: Metadata = { title: "Pano" };

const STOCK: AlertRule[] = ["MISSING_CRITICAL", "BELOW_TARGET"];
const OWN_PLACE: AlertRule[] = [
  "EXPIRY_SOON",
  "EXPIRED_STT",
  "EXPIRED_TETT",
  "EXPIRED_SKT",
  "NO_DATE",
  "CHECK_DUE",
  "SEASON_WINTER",
  "SEASON_SUMMER",
  "QUAKE_NEARBY",
];
const STOCK_RULES = new Set<string>(STOCK);
/** "Bugün" kartında ayrıca satır açılmayan kurallar: panoda kendi yeri var ya da yalnızca Uyarılar sayfasında durur. */
const NOT_TODAY = new Set<string>([...STOCK, ...OWN_PLACE]);

/** "22 Aralık Salı" */
const dayText = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  const part = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString("tr-TR", { timeZone: "UTC", ...o });
  return `${part({ day: "numeric", month: "long" })} ${part({ weekday: "long" })}`;
};

const iconButton = "flex size-12 shrink-0 items-center justify-center rounded-lg border bg-card text-foreground transition-colors hover:bg-muted";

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
  const stockAlertCount = d.alerts.filter((a) => STOCK_RULES.has(a.rule)).length;
  // Yakın deprem: en üstte ayrı şerit (en yenisi; uyarılar listesinde de görünür)
  const quakeAlert = d.alerts
    .filter((a) => a.rule === "QUAKE_NEARBY")
    .sort((x, y) => String((y.payload as { occurredAt?: string }).occurredAt).localeCompare(String((x.payload as { occurredAt?: string }).occurredAt)))[0];
  const { due, upcoming } = todoItems({
    today,
    alerts: d.alerts
      .filter((a) => !NOT_TODAY.has(a.rule) && (a.severity === "critical" || a.severity === "high"))
      .map((a) => ({ id: a.id, title: a.title, href: alertLink(a).href })),
    expired: d.expired,
    checks: d.checks,
  });
  const ps = d.primaryStock;
  const mainAutonomy = autonomy.find((r) => r.plan.id === ps?.plan.id) ?? null;
  // Büyük başlığı "kaç gün yeter" kartı taşır; plan yoksa hane adı
  const HouseholdName = ps ? "p" : "h1";
  const SeasonIcon = (seasonPayload?.season ?? d.season.next) === "winter" ? Snowflake : Sun;

  return (
    <div className="space-y-3 lg:space-y-5" data-wide>
      <header className="mb-4 flex min-h-12 items-center gap-2.5 lg:mb-5">
        <LogoMark className="h-10 w-auto lg:hidden" />
        <div className="min-w-0 flex-1">
          <HouseholdName className="line-clamp-2 text-lg leading-tight font-semibold break-words lg:text-2xl">{d.model.household.name}</HouseholdName>
          <p className="text-sm text-muted-foreground">{dayText(today)}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Link href="/ara" aria-label="Ara" className={iconButton} data-testid="search-link">
            <Search className="size-5" aria-hidden />
          </Link>
          <Link href="/ayarlar" aria-label="Ayarlar" className={`${iconButton} lg:hidden`}>
            <Settings className="size-5" aria-hidden />
          </Link>
          {writable ? <QuickAdd locations={locations.map((l) => ({ id: l.id, name: l.name }))} aiLabel={aiEnabled()} /> : null}
          <AppBadge count={badgeCount(d.alerts)} />
        </div>
      </header>

      {quakeAlert ? (
        <Link
          href={alertLink(quakeAlert).href ?? "/deprem"}
          className="flex min-h-16 items-center gap-3 rounded-lg border-2 border-destructive/50 bg-destructive/10 p-4 hover:bg-destructive/15"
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
        <section className="space-y-3 rounded-lg border border-primary/40 bg-primary/10 p-4" data-testid="stock-intro">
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

      {autopilot && (autopilot.added > 0 || autopilot.updated > 0) ? (
        <p role="status" className="rounded-lg border bg-muted p-3 text-sm">
          Döner kiler: bu ayın yenileme miktarları alışveriş listesine eklendi ({autopilot.added + autopilot.updated} kalem).{" "}
          <Link href="/liste" className="font-medium text-primary underline-offset-2 hover:underline">
            Listeye git
          </Link>
        </p>
      ) : null}

      {/* Telefonda tek sütun ve öncelik sırası (kaç gün → bugün → yakında → eksik); geniş ekranda iki sütun. */}
      <div className="flex flex-col gap-3 lg:grid lg:grid-cols-[7fr_5fr] lg:items-start lg:gap-5">
        <div className="contents lg:grid lg:gap-5">
          {ps ? <SupplyHero autonomy={mainAutonomy} plan={ps.plan} score={ps.score} /> : null}

          <PanoCard labelledBy="yakinda" className="order-3">
            <CardHead
              id="yakinda"
              title="Yakında tüketin"
              action={
                d.expiring.length > 4 ? (
                  <Link href="/envanter?tarih=soon" className={headLink}>
                    Tümü ({d.expiring.length})
                  </Link>
                ) : null
              }
            />
            {d.expiring.length === 0 ? (
              <p className="text-muted-foreground">Önümüzdeki 30 günde tarihi dolan ürün yok.</p>
            ) : (
              <ul className="divide-y">
                {d.expiring.slice(0, 4).map((l) => (
                  <li key={l.id}>
                    <Link href={`/envanter/${l.id}`} className="flex min-h-16 items-center justify-between gap-3 py-2.5">
                      <span className="min-w-0">
                        <span className="block leading-snug font-medium break-words">{l.title}</span>
                        <span className="block text-sm text-muted-foreground">
                          {formatNumber(l.quantity, 2)} {l.unit}
                          {l.locationName ? ` · ${l.locationName}` : ""}
                        </span>
                      </span>
                      <span className="shrink-0 text-right whitespace-nowrap">
                        <span className="block font-medium tabular-nums">{l.daysLeft === 0 ? "bugün" : `${l.daysLeft} gün`}</span>
                        <span className="block text-sm text-muted-foreground">{formatLotDate(l.expiry, l.datePrecision)}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </PanoCard>
        </div>

        <div className="contents lg:grid lg:gap-5">
          <TodayCard due={due} upcoming={upcoming} writable={writable} className="order-2" />

          <PanoCard labelledBy="kritik-eksik" className="order-4">
            <CardHead
              id="kritik-eksik"
              title={d.criticalGaps.length ? `${d.criticalGaps.length} kritik eksik` : "Kritik eksik yok"}
              action={
                d.criticalGaps.length ? (
                  <Link href={`/plan?plan=${ps?.plan.id ?? ""}&goster=kritik`} className={headLink}>
                    Tümü
                  </Link>
                ) : null
              }
            />
            {d.criticalGaps.length === 0 ? (
              <p className="text-muted-foreground">{ps ? "Kritik kalemlerin hepsi tamam." : "Henüz plan yok."}</p>
            ) : (
              <>
                <ul className="divide-y">
                  {d.criticalGaps.slice(0, 3).map((g) => (
                    <li key={g.catalogItemId} className="flex min-h-12 items-center justify-between gap-3 py-2">
                      <span className="min-w-0 break-words">{g.name}</span>
                      <span className="shrink-0 font-medium tabular-nums">
                        {formatNumber(g.gap, 2)} {g.unit}
                      </span>
                    </li>
                  ))}
                </ul>
                {writable ? (
                  <div className="mt-2">
                    <AddGapsButton label="Hepsini listeye ekle" items={d.criticalGaps.filter((g) => g.buyable).map((g) => gapToListInput(g))} />
                  </div>
                ) : null}
              </>
            )}
          </PanoCard>
        </div>
      </div>

      <InstallCard placement="pano" />
      <EmergencyWarmup householdId={ctx.householdId} userId={ctx.user.id} />

      <div className="pt-4">
        <MoreList>
          {d.alerts.length ? (
            <MoreLink
              href="/uyarilar"
              icon={Bell}
              title={`Uyarılar (${d.alerts.length})`}
              note={stockAlertCount ? `${stockAlertCount} tanesi hedefin altındaki kalemler` : null}
            />
          ) : null}
          <MoreLink
            href="/aile-karti"
            plain
            icon={IdCard}
            title="Aile kartı"
            note={isFamilyCardEmpty(familyCard) ? "Henüz boş: buluşma yeri, vanalar, telefonlar" : "Buluşma yeri, vanalar, telefonlar"}
          />
          <MoreLink href="/api/yazdir?tur=canta" plain icon={Printer} title="Çanta listesi" note="Yazdırılabilir" />
          <MoreLink href="/tarifler" icon={ChefHat} title="Bu hafta ne pişirsek?" note={recipes.map((r) => r.recipe.name).join(", ") || "Kilerdeki ürünlerle tarifler"} />
          {ps ? (
            <MoreDetails icon={Hourglass} title="Kaç gün dayanırız?" note="Hesabın gerekçesi ve planlar">
              <div className="space-y-4">
                <AutonomyDetails rows={autonomy} />
                {d.history.length > 1 ? (
                  <div className="flex items-center justify-between gap-3 border-t pt-3">
                    <span>Hazırlık skorunun gidişi</span>
                    <Sparkline values={d.history.map((h) => h.score)} />
                  </div>
                ) : null}
                {d.otherStocks.map((s) => (
                  <Link key={s.plan.id} href={`/plan?plan=${s.plan.id}`} className="block min-h-12 space-y-1.5">
                    <span className="flex justify-between gap-3">
                      <span>{s.plan.name} hazırlığı</span>
                      <span className="tabular-nums">%{Math.round(s.score.score * 100)}</span>
                    </span>
                    <ProgressBar value={s.score.score} />
                  </Link>
                ))}
              </div>
            </MoreDetails>
          ) : null}
          <MoreDetails
            icon={SeasonIcon}
            title={seasonPayload ? (seasonAlert?.title ?? "Mevsim") : `Mevsim: ${seasonLabel[d.season.current]}`}
            note={seasonPayload ? "Yapılacaklar ve riskli konumlar" : `${seasonLabel[d.season.next]} hazırlığı ${d.season.daysToNext} gün sonra`}
          >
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
          </MoreDetails>
          <MoreDetails icon={CalendarClock} title="Tarih çizelgesi" note="Önümüzdeki 12 ay">
            <ExpiryTimeline months={d.months} />
          </MoreDetails>
          {d.spending.length ? (
            <MoreDetails icon={ReceiptText} title="Harcama" note="Siparişlerden">
              <SpendingBars rows={d.spending} total={d.spendTotal} />
            </MoreDetails>
          ) : null}
        </MoreList>
      </div>

      <p className="px-1 text-sm text-muted-foreground">{DISCLAIMER}</p>
    </div>
  );
}
