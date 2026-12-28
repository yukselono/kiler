import { CalendarRange, ChevronDown, Info, ScanLine, ShieldAlert, TriangleAlert, Upload, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { categoryIcon, KilerIcon } from "@/components/app/kiler-icon";
import { PageHeader } from "@/components/app/page-header";
import { CardHead, headLink } from "@/components/dashboard/pano-card";
import { MoreDetails, MoreLink, MoreList } from "@/components/dashboard/more-list";
import { AddGapsButton, AddTargetButton } from "@/components/plan/plan-bulk";
import { NewPlanButton, PlanEditButton, type PlanSummary, PlanTabs } from "@/components/plan/plan-controls";
import type { PicksData } from "@/components/plan/picks";
import type { PrefDrawerData } from "@/components/plan/pref-drawer";
import { type StockContext, TargetRow, type TargetRowData } from "@/components/plan/target-row";
import { TaskRow } from "@/components/plan/task-row";
import { UncountedCard } from "@/components/plan/uncounted";
import { RiskNotes } from "@/components/risk/risk-notes";
import { Button } from "@/components/ui/button";
import { isBuyable, TASK_CATEGORY } from "@/lib/catalog/buyable";
import { canWrite, requireMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import type { Plan } from "@/lib/db/schema";
import { computeTargets } from "@/lib/engine";
import type { Outage } from "@/lib/engine/types";
import { CATEGORIES, DISCLAIMER, durationLabel, formatNumber, outageLabel, priorityOrder, seasonLabel } from "@/lib/i18n/tr";
import { productTitle } from "@/lib/inventory/title";
import { gapToListInput } from "@/lib/list-input";
import { isVegetarian } from "@/lib/engine/needs";
import { picksFor } from "@/lib/plan/picks";
import { planHeadline } from "@/lib/plan-view";
import { countryOf } from "@/lib/risk/countries";
import { provinceName, resolveRisks, riskNames } from "@/lib/risk/plan";
import type { ListAddInput } from "@/lib/services/list";
import { listItems } from "@/lib/services/list";
import { productOptions } from "@/lib/services/catalog-options";
import { buildEngineInput, type CatalogEntry, loadHouseholdModel, placeOf, primaryPlan } from "@/lib/services/model";
import { listLocations } from "@/lib/services/inventory";
import { getPlanStock } from "@/lib/services/targets";
import { uncountedLots } from "@/lib/services/uncounted";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Plan ve öneriler" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? undefined;
/** Kritik kartında açıkta duran kalem sayısı; kalanı "Tümü"nde */
const CRITICAL_SHOWN = 5;
/** Telefonda daha az: "listeye ekle" ilk ekranda kalsın */
const CRITICAL_SHOWN_PHONE = 3;
const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

function toSummary(p: Plan): PlanSummary {
  return {
    id: p.id,
    name: p.name,
    days: p.days,
    outages: p.outages,
    evacuation: p.evacuation,
    seasonMode: p.seasonMode,
    campStove: p.campStove,
    active: p.active,
    risks: p.evacuation ? null : p.risks,
  };
}

export default async function PlanPage({ searchParams }: PageProps<"/plan">) {
  const ctx = await requireMember("/plan");
  const sp = await searchParams;
  const writable = canWrite(ctx.role);
  const today = todayInTz(ctx.household.timezone);
  const model = await loadHouseholdModel(db, ctx.householdId);
  const home = {
    floor: model.household.floor,
    hasBoosterPump: model.household.hasBoosterPump,
    heating: model.household.heating,
    cooking: model.household.cooking,
    balcony: model.household.balcony,
    hasCar: model.household.hasCar,
  };
  const h = model.household;
  const setting = { home, place: { country: h.country, city: h.city ?? "", district: h.district ?? "" }, bag: model.plans.some((p) => p.evacuation && p.active) };
  const current = model.plans.find((p) => p.id === one(sp.plan)) ?? primaryPlan(model);

  if (!current) {
    return (
      <div className="space-y-4">
        <PageHeader title="Plan ve öneriler" />
        <p className="text-muted-foreground">Henüz bir plan yok. Bir plan oluşturduğunuzda haneniz için hedefler hesaplanır.</p>
        {writable ? <NewPlanButton setting={setting} /> : null}
      </div>
    );
  }

  const show = one(sp.goster) === "eksik" ? "eksik" : one(sp.goster) === "kritik" ? "kritik" : "hepsi";
  const [stock, list, products, locations] = await Promise.all([
    getPlanStock(db, model, current, today),
    listItems(db, ctx.householdId),
    writable ? productOptions(db, ctx.householdId) : Promise.resolve([]),
    writable ? listLocations(db, ctx.householdId) : Promise.resolve([]),
  ]);
  const uncounted = await uncountedLots(db, model, stock, today);
  const stockContext: StockContext = { locations: locations.map((l) => ({ id: l.id, name: l.name })), today, inBag: current.evacuation };
  const engine = computeTargets(buildEngineInput(model, current, today));
  const risks = current.risks && !current.evacuation ? resolveRisks(current.risks, placeOf(h)) : null;
  const onList = new Set(list.map((l) => l.catalogItemId));
  const productsByItem = new Map<string, typeof products>();
  for (const p of products) if (p.catalogItemId) productsByItem.set(p.catalogItemId, [...(productsByItem.get(p.catalogItemId) ?? []), p]);
  const prefsFor = (entry: CatalogEntry): PrefDrawerData => ({
    catalogItemId: entry.item.id,
    itemName: entry.item.name,
    unit: entry.item.unit,
    preferredProductId: entry.pref?.preferredProductId ?? null,
    preferredSource: entry.pref?.preferredSource ?? null,
    priority: entry.pref?.priority ?? null,
    checkIntervalDays: entry.pref?.checkIntervalDays ?? null,
    defaults: {
      source: entry.item.preferredSource,
      priority: entry.item.defaultPriority,
      checkIntervalDays: entry.item.checkIntervalDays,
      pack: entry.item.packSize && entry.item.packUnit ? `${formatNumber(entry.item.packSize, 2)} ${entry.item.packUnit}` : null,
    },
    products: (productsByItem.get(entry.item.id) ?? []).map((p) => ({
      id: p.id,
      label: productTitle(p),
      packSize: p.packSize,
      packUnit: p.packUnit,
      kcalPerPack: p.kcalPerPack,
    })),
  });

  const vegetarianOnly = model.people.length > 0 && model.people.every(isVegetarian);
  const picksOf = ({ item }: CatalogEntry): PicksData | null => {
    const options = item.householdId ? [] : picksFor(item.slug, { vegetarianOnly });
    if (!options.length) return null;
    const mine = list.filter((r) => r.catalogItemId === item.id && options.some((o) => o.title === r.title));
    return { options, listed: Object.fromEntries(mine.map((r) => [r.title, r.quantity])) };
  };

  const rows = stock.lines
    .map((l) => {
      const entry = model.byId.get(l.catalogItemId);
      if (!entry) return null;
      const row: TargetRowData & { category: string } = {
        planId: current.id,
        catalogItemId: l.catalogItemId,
        name: entry.item.name,
        unit: l.target.unit,
        priority: l.target.priority,
        quantity: l.target.quantity,
        computedQuantity: l.computedQuantity,
        isOverride: l.isOverride,
        pack: l.target.pack ?? null,
        current: l.current,
        covered: l.covered ?? 0,
        atHome: l.atHome,
        gap: l.gap,
        ratio: l.ratio,
        expiringSoon: l.expiringSoon,
        expired: l.expired,
        expiredTett: l.expiredTett,
        reason: l.target.reason,
        trace: l.target.trace,
        note: l.target.note ?? null,
        onList: onList.has(l.catalogItemId),
        listable: isBuyable(entry.item, l.target.priority),
        stockNote: l.stockNote ?? null,
        prefs: writable && entry.item.category !== TASK_CATEGORY ? prefsFor(entry) : null,
        stock:
          writable && entry.item.category !== TASK_CATEGORY
            ? {
                id: entry.item.id,
                name: entry.item.name,
                category: entry.item.category,
                unit: entry.item.unit,
                dateTypeDefault: entry.item.dateTypeDefault,
                packSize: entry.item.packSize,
                packUnit: entry.item.packUnit,
              }
            : null,
        picks: l.target.unit === "kcal" && l.gap > 0 && isBuyable(entry.item, l.target.priority) ? picksOf(entry) : null,
        isTask: entry.item.category === TASK_CATEGORY,
        taskDoneOn: entry.pref?.doneOn ?? null,
        uncounted: uncounted.filter((u) => u.itemId === l.catalogItemId),
        category: entry.item.category,
      };
      return row;
    })
    .filter((r): r is NonNullable<typeof r> => r !== null)
    .sort((a, b) => priorityOrder.indexOf(a.priority) - priorityOrder.indexOf(b.priority) || a.name.localeCompare(b.name, "tr"));

  const visible = rows.filter((r) => (show === "eksik" ? r.gap > 0 : show === "kritik" ? r.priority === "kritik" : true));
  const groups = new Map<string, typeof rows>();
  for (const r of visible) groups.set(r.category, [...(groups.get(r.category) ?? []), r]);
  const order = (c: string) => {
    const i = (CATEGORIES as readonly string[]).indexOf(c);
    return i === -1 ? 99 : i;
  };
  const grouped = [...groups.entries()].sort((a, b) => order(a[0]) - order(b[0]));

  const toList = (from: typeof rows): ListAddInput[] =>
    from
      .filter((r) => r.gap > 0 && r.listable && !r.atHome)
      .map((r) => gapToListInput({ catalogItemId: r.catalogItemId, planId: current.id, gap: r.gap, unit: r.unit, pack: r.pack }));
  const gaps = toList(rows);
  // Su ve gıda önce: kategori sırası, sonra ad
  const critical = rows
    .filter((r) => r.priority === "kritik" && r.gap > 0)
    .sort((a, b) => order(a.category) - order(b.category) || a.name.localeCompare(b.name, "tr"));
  const criticalToList = toList(critical);
  const facts = [
    model.plans.length > 1 ? null : current.name,
    current.name.includes(durationLabel(current.days)) || current.name.includes(`${current.days} gün`) ? null : durationLabel(current.days),
    current.evacuation ? "evden çıkış" : null,
    current.active ? null : "etkin değil",
  ].filter(Boolean);
  const basis = engine.summary
    ? `Günde ${formatNumber(engine.summary.kcalPerDay, 0)} kcal ve ${formatNumber(engine.summary.drinkingLPerDay, 1)} L su`
    : null;
  const done = rows.filter((r) => r.gap <= 0).length;
  const targetIds = new Set(rows.map((r) => r.catalogItemId));
  const addable = model.catalog
    .filter((c) => !targetIds.has(c.item.id))
    .map((c) => ({ id: c.item.id, name: c.item.name, category: c.item.category, unit: c.item.unit }))
    .sort((a, b) => order(a.category) - order(b.category) || a.name.localeCompare(b.name, "tr"));
  const filterHref = (g: string) => `/plan?plan=${current.id}${g === "hepsi" ? "" : `&goster=${g}`}`;
  const welcome = one(sp.ilk) === "1";

  return (
    <div className="space-y-5" data-wide>
      <PageHeader
        title="Plan ve öneriler"
        description={`${model.household.name} · ${model.people.length} kişi${model.pets.length ? ` · ${model.pets.length} evcil hayvan` : ""}`}
        action={writable ? <NewPlanButton setting={setting} /> : null}
      />

      {welcome ? (
        <section className="space-y-3 rounded-[1.375rem] border border-primary/40 bg-primary/10 p-4 lg:p-6" data-testid="welcome">
          <h2 className="font-semibold">İlk önerileriniz hazır</h2>
          <p className="text-sm">
            {model.people.length} kişi ve {durationLabel(current.days)} için {rows.length} kalemlik bir hedef listesi hesaplandı. Şimdi elinizdeki
            stoğu girin: evde dolaşırken tur modunu kullanın ya da mevcut tablonuzu içe aktarın. Eksikleri tek dokunuşla alışveriş listesine de
            ekleyebilirsiniz.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button asChild className="h-12">
              <Link href="/tur">
                <ScanLine /> Tura başla
              </Link>
            </Button>
            <Button asChild variant="outline" className="h-12">
              <Link href="/ayarlar/aktar">
                <Upload /> Tablomu içe aktar
              </Link>
            </Button>
          </div>
          {writable ? <AddGapsButton items={gaps} variant="outline" label={`Eksikleri alışveriş listesine ekle (${gaps.length})`} /> : null}
        </section>
      ) : null}

      {model.plans.length > 1 ? <PlanTabs plans={model.plans.map(toSummary)} currentId={current.id} /> : null}

      {/* Telefonda sıra: durum → kritik eksikler → kategoriler → daha fazlası; geniş ekranda iki sütun. */}
      <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[7fr_5fr] lg:items-start">
        <div className="contents lg:grid lg:gap-5">
          <section className="kiler-hero rounded-[1.375rem] px-4 pt-5 pb-3 lg:px-6 lg:pt-6 lg:pb-4" aria-labelledby="plan-durum" data-testid="plan-hero">
            {/* Birden çok planda ad zaten üstteki sekmede */}
            {facts.length ? <p className="mb-1 text-sm font-medium first-letter:uppercase lg:text-base">{facts.join(" · ")}</p> : null}
            <h2 id="plan-durum" className="text-[1.75rem] leading-[1.15] font-semibold tracking-tight text-balance lg:text-4xl">
              {planHeadline(done, rows.length)}
            </h2>
            {risks?.length ? (
              <p className="mt-2 text-[0.9375rem] leading-snug text-pretty" data-testid="plan-risks">
                {riskNames(risks.map((r) => r.key))} {risks.length > 1 ? "risklerine" : "riskine"} göre
              </p>
            ) : null}
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-foreground/15 pt-3 text-[0.9375rem]">
              <span>
                Hazırlık <b className="font-semibold tabular-nums">%{Math.round(stock.score.score * 100)}</b>
              </span>
              <span>
                Kritik <b className="font-semibold tabular-nums">%{Math.round(stock.score.criticalScore * 100)}</b>
              </span>
              {writable ? (
                <span className="ml-auto">
                  <PlanEditButton plan={toSummary(current)} setting={setting} canDelete={model.plans.length > 1} />
                </span>
              ) : null}
            </div>
          </section>

          {!current.risks && !current.evacuation && writable ? (
            <section aria-labelledby="risk-sec" className="flex flex-col gap-3 rounded-[1.375rem] border border-primary/40 bg-primary/10 p-4 sm:flex-row sm:items-center sm:justify-between lg:p-6" data-testid="risk-prompt">
              <div>
                <h2 id="risk-sec" className="font-semibold">
                  Bu plan hangi risklere göre olsun?
                </h2>
                <p className="text-sm">Siber saldırı, salgın, deprem, sel… Seçtikleriniz süreyi ve ürünleri belirler.</p>
              </div>
              <PlanEditButton plan={toSummary(current)} setting={setting} canDelete={false} pickRisks />
            </section>
          ) : null}

          <section aria-labelledby="kalemler" className="order-3 space-y-3">
            <div className="flex min-h-11 items-center justify-between gap-2">
              <h2 id="kalemler" className="px-1 text-[1.1875rem] leading-tight font-semibold tracking-tight">
                Bütün kalemler
              </h2>
              {writable && addable.length ? <AddTargetButton planId={current.id} options={addable} /> : null}
            </div>
            <nav aria-label="Filtre" className="flex gap-2">
              {(
                [
                  ["hepsi", "Tümü"],
                  ["eksik", "Eksikler"],
                  ["kritik", "Kritik"],
                ] as const
              ).map(([g, label]) => (
                <Link
                  key={g}
                  href={filterHref(g)}
                  scroll={false}
                  aria-current={show === g ? "page" : undefined}
                  className={cn(
                    "inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-medium",
                    show === g ? "border-primary bg-primary/10" : "bg-card hover:bg-muted",
                  )}
                >
                  {label}
                </Link>
              ))}
            </nav>
            {grouped.length === 0 ? (
              <p className="rounded-[1.375rem] border border-dashed p-6 text-center text-muted-foreground">
                {show === "eksik" ? "Eksik yok. Harika!" : "Gösterilecek kalem yok."}
              </p>
            ) : (
              <ul className="divide-y overflow-hidden rounded-[1.375rem] bg-card dark:border">
                {grouped.map(([category, items]) => {
                  const missing = items.filter((i) => i.gap > 0).length;
                  const missingCritical = items.filter((i) => i.gap > 0 && i.priority === "kritik").length;
                  return (
                    // Filtreli bağlantılar (bildirim, e-posta, pano) aranan kalemleri açık gösterir
                    <li key={`${show}-${category}`}>
                      <details className="group/kategori" open={show !== "hepsi"} data-testid="plan-category">
                        <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-4 py-2.5 group-open/kategori:bg-secondary/60 hover:bg-muted focus-visible:-outline-offset-2 lg:px-6 [&::-webkit-details-marker]:hidden">
                          <KilerIcon name={categoryIcon(category)} />
                          <h3 className="min-w-0 flex-1 text-base font-medium group-open/kategori:font-semibold">{category}</h3>
                          {missingCritical ? <span className="shrink-0 text-sm font-medium text-destructive tabular-nums">{missingCritical} kritik</span> : null}
                          <span className={cn("shrink-0 tabular-nums", missing ? "" : "font-medium text-success")}>
                            {missing ? `${missing} eksik` : "Tamam"}
                          </span>
                          <ChevronDown className="size-5 shrink-0 text-muted-foreground transition-transform group-open/kategori:rotate-180" aria-hidden />
                        </summary>
                        <ul className="divide-y border-t">
                          {items.map((t) => (
                            t.isTask ? (
                              <TaskRow key={t.catalogItemId} t={t} writable={writable} />
                            ) : (
                              <TargetRow key={t.catalogItemId} t={t} writable={writable} stockContext={stockContext} />
                            )
                          ))}
                        </ul>
                      </details>
                    </li>
                  );
                })}
              </ul>
            )}
            {writable && !welcome ? <AddGapsButton items={gaps} variant="outline" label={`Tüm eksikleri listeye ekle (${gaps.length})`} /> : null}
          </section>
        </div>

        <div className="contents lg:grid lg:gap-5">
          <UncountedCard items={uncounted} writable={writable} />
          {/* Kritik süzgeci açıkken aynı kalemler zaten listede */}
          {show !== "kritik" ? (
            <section aria-labelledby="kritik-eksikler" className="order-2 rounded-[1.375rem] bg-card py-5 dark:border lg:py-6" data-testid="plan-critical">
              <div className="px-4 lg:px-6">
                <CardHead
                  id="kritik-eksikler"
                  title={critical.length ? `${critical.length} kritik eksik` : "Kritik eksik yok"}
                  action={
                    critical.length > CRITICAL_SHOWN_PHONE ? (
                      <Link href={filterHref("kritik")} scroll={false} className={headLink}>
                        Tümü ({critical.length})
                      </Link>
                    ) : null
                  }
                />
              </div>
              {critical.length ? (
                <>
                  <ul className="divide-y">
                    {critical.slice(0, CRITICAL_SHOWN).map((t, i) => {
                      const className = i >= CRITICAL_SHOWN_PHONE ? "max-lg:hidden" : undefined;
                      return t.isTask ? (
                        <TaskRow key={t.catalogItemId} t={t} writable={writable} className={className} />
                      ) : (
                        <TargetRow key={t.catalogItemId} t={t} writable={writable} stockContext={stockContext} hidePriority className={className} />
                      );
                    })}
                  </ul>
                  {writable && !welcome ? (
                    <div className="mt-3 px-4 lg:px-6">
                      <AddGapsButton items={criticalToList} label={`Kritik eksikleri listeye ekle (${criticalToList.length})`} />
                    </div>
                  ) : null}
                </>
              ) : (
                <p className="px-4 text-muted-foreground lg:px-6">Kritik kalemlerin hepsi tamam.</p>
              )}
            </section>
          ) : null}

          <div className="order-4">
            <MoreList>
              {done < rows.length ? (
                <MoreLink href={`/plan/butce?plan=${current.id}`} icon={Wallet} title="Bütçeyle tamamla" note="Elinizdeki parayla önce neyi almalı" />
              ) : null}
              {engine.notes.length ? (
                <MoreDetails icon={TriangleAlert} title="Bu senaryoda dikkat" note={engine.notes.length === 1 ? "1 uyarı" : `${engine.notes.length} uyarı`}>
                  <ul className="list-disc space-y-2 pl-5">
                    {engine.notes.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                </MoreDetails>
              ) : null}
              {risks ? (
                <MoreDetails icon={ShieldAlert} title="Risklere göre ne yapmalı" note={[h.district, provinceName(placeOf(h)) ?? countryOf(h.country).name].filter(Boolean).join(", ")}>
                  <RiskNotes risks={risks} />
                </MoreDetails>
              ) : null}
              <MoreDetails icon={Info} title="Hesap neye dayanıyor" note={basis}>
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
                  {engine.summary ? (
                    <>
                      <dt className="text-muted-foreground">Günlük enerji</dt>
                      <dd className="text-right font-medium tabular-nums">{formatNumber(engine.summary.kcalPerDay, 0)} kcal</dd>
                      <dt className="text-muted-foreground">İçme + yemek suyu</dt>
                      <dd className="text-right font-medium tabular-nums">{formatNumber(engine.summary.drinkingLPerDay, 1)} L/gün</dd>
                    </>
                  ) : null}
                  <dt className="text-muted-foreground">Kesintiler</dt>
                  <dd className="text-right font-medium">{engine.effectiveOutages.map((o: Outage) => outageLabel[o]).join(", ") || "—"}</dd>
                  <dt className="text-muted-foreground">Mevsim</dt>
                  <dd className="text-right font-medium">{engine.seasons.map((s) => seasonLabel[s]).join(", ") || "Geçiş dönemi"}</dd>
                </dl>
              </MoreDetails>
              {engine.rotation ? (
                <MoreDetails icon={CalendarRange} title="Döner kiler takvimi" note={`Yaklaşık ${formatNumber(engine.rotation.storageLitres, 0)} L depolama hacmi`}>
                  <p className="text-sm text-muted-foreground">{engine.rotation.note}</p>
                  <div className="mt-2 divide-y">
                    {engine.rotation.months.map((m) => {
                      const [y, mo] = m.month.split("-").map(Number);
                      return (
                        <details key={m.month}>
                          <summary className="flex min-h-12 cursor-pointer items-center font-medium">
                            {MONTHS[mo - 1]} {y} · {m.items.length} kalem
                          </summary>
                          <ul className="space-y-1 pb-3 text-sm">
                            {m.items.map((i) => (
                              <li key={i.slug} className="flex justify-between gap-2">
                                <span>{model.bySlug.get(i.slug)?.item.name ?? i.slug}</span>
                                <span className="tabular-nums text-muted-foreground">
                                  {formatNumber(i.quantity, 2)} {i.unit}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </details>
                      );
                    })}
                  </div>
                </MoreDetails>
              ) : null}
            </MoreList>
          </div>
        </div>
      </div>

      <p className="max-w-prose text-xs text-muted-foreground">{DISCLAIMER}</p>
    </div>
  );
}
