import { CalendarRange, Info, ScanLine, Upload, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { ScoreRing } from "@/components/app/score";
import { AddGapsButton, AddTargetButton } from "@/components/plan/plan-bulk";
import { DurationChips, NewPlanButton, PlanEditButton, type PlanSummary, PlanTabs } from "@/components/plan/plan-controls";
import type { PrefDrawerData } from "@/components/plan/pref-drawer";
import { TargetRow, type TargetRowData } from "@/components/plan/target-row";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { isBuyable, TASK_CATEGORY } from "@/lib/catalog/buyable";
import { canWrite, requireMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import type { Plan } from "@/lib/db/schema";
import { computeTargets } from "@/lib/engine";
import type { Outage } from "@/lib/engine/types";
import { CATEGORIES, DISCLAIMER, durationLabel, formatNumber, outageLabel, priorityOrder, seasonLabel } from "@/lib/i18n/tr";
import { gapToListInput } from "@/lib/list-input";
import type { ListAddInput } from "@/lib/services/list";
import { listItems } from "@/lib/services/list";
import { productOptions } from "@/lib/services/catalog-options";
import { buildEngineInput, type CatalogEntry, loadHouseholdModel, primaryPlan } from "@/lib/services/model";
import { getPlanStock } from "@/lib/services/targets";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Plan ve öneriler" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? undefined;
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
  const current = model.plans.find((p) => p.id === one(sp.plan)) ?? primaryPlan(model);

  if (!current) {
    return (
      <div className="space-y-4">
        <PageHeader title="Plan ve öneriler" />
        <p className="text-muted-foreground">Henüz bir plan yok. Bir plan oluşturduğunuzda haneniz için hedefler hesaplanır.</p>
        {writable ? <NewPlanButton home={home} /> : null}
      </div>
    );
  }

  const show = one(sp.goster) === "eksik" ? "eksik" : one(sp.goster) === "kritik" ? "kritik" : "hepsi";
  const [stock, list, products] = await Promise.all([
    getPlanStock(db, model, current, today),
    listItems(db, ctx.householdId),
    writable ? productOptions(db, ctx.householdId) : Promise.resolve([]),
  ]);
  const engine = computeTargets(buildEngineInput(model, current, today));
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
      label: [p.brand, p.name].filter(Boolean).join(" "),
      packSize: p.packSize,
      packUnit: p.packUnit,
      kcalPerPack: p.kcalPerPack,
    })),
  });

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

  const gaps: ListAddInput[] = rows
    .filter((r) => r.gap > 0 && r.listable)
    .map((r) => gapToListInput({ catalogItemId: r.catalogItemId, planId: current.id, gap: r.gap, unit: r.unit, pack: r.pack }));
  const done = rows.filter((r) => r.gap <= 0).length;
  const targetIds = new Set(rows.map((r) => r.catalogItemId));
  const addable = model.catalog
    .filter((c) => !targetIds.has(c.item.id))
    .map((c) => ({ id: c.item.id, name: c.item.name, category: c.item.category, unit: c.item.unit }))
    .sort((a, b) => order(a.category) - order(b.category) || a.name.localeCompare(b.name, "tr"));
  const filterHref = (g: string) => `/plan?plan=${current.id}${g === "hepsi" ? "" : `&goster=${g}`}`;
  const welcome = one(sp.ilk) === "1";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Plan ve öneriler"
        description={`${model.household.name} · ${model.people.length} kişi${model.pets.length ? ` · ${model.pets.length} evcil hayvan` : ""}`}
        action={writable ? <NewPlanButton home={home} /> : null}
      />

      {welcome ? (
        <section className="space-y-3 rounded-2xl border border-primary/40 bg-primary/10 p-4" data-testid="welcome">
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

      <section className="space-y-4 rounded-2xl border bg-card p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="font-semibold">{current.name}</h2>
            <p className="text-sm text-muted-foreground">
              {durationLabel(current.days)}
              {current.evacuation ? " · evden çıkış" : ""}
              {current.active ? "" : " · etkin değil"}
            </p>
          </div>
          {writable ? <PlanEditButton plan={toSummary(current)} home={home} canDelete={model.plans.length > 1} /> : null}
        </div>
        <DurationChips plan={toSummary(current)} writable={writable} />
        <div className="flex items-center justify-around">
          <ScoreRing value={stock.score.score} label="Hazırlık" />
          <ScoreRing value={stock.score.criticalScore} label="Yalnızca Kritik" />
        </div>
        <p className="text-center text-sm text-muted-foreground">
          {done}/{rows.length} kalem tamam
        </p>
        {done < rows.length ? (
          <Button asChild variant="outline" className="h-12 w-full">
            <Link href={`/plan/butce?plan=${current.id}`}>
              <Wallet aria-hidden /> Bütçeyle tamamla
            </Link>
          </Button>
        ) : null}
        <dl className="grid grid-cols-2 gap-3 text-sm">
          {engine.summary ? (
            <>
              <div>
                <dt className="text-muted-foreground">Günlük enerji</dt>
                <dd className="font-medium tabular-nums">{formatNumber(engine.summary.kcalPerDay, 0)} kcal</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">İçme + yemek suyu</dt>
                <dd className="font-medium tabular-nums">{formatNumber(engine.summary.drinkingLPerDay, 1)} L/gün</dd>
              </div>
            </>
          ) : null}
          <div>
            <dt className="text-muted-foreground">Kesintiler</dt>
            <dd className="mt-1 flex flex-wrap gap-1">
              {engine.effectiveOutages.length ? (
                engine.effectiveOutages.map((o: Outage) => (
                  <Badge key={o} variant="outline">
                    {outageLabel[o]}
                  </Badge>
                ))
              ) : (
                <span>—</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Mevsim</dt>
            <dd className="mt-1 flex flex-wrap gap-1">
              {engine.seasons.length ? (
                engine.seasons.map((s) => (
                  <Badge key={s} variant="outline">
                    {seasonLabel[s]}
                  </Badge>
                ))
              ) : (
                <span>Geçiş dönemi</span>
              )}
            </dd>
          </div>
        </dl>
        {engine.notes.length ? (
          <ul className="space-y-1 text-sm">
            {engine.notes.map((n) => (
              <li key={n} className="flex gap-2">
                <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <span>{n}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {writable && !welcome ? <AddGapsButton items={gaps} label={`Tüm eksikleri listeye ekle (${gaps.length})`} /> : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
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
              aria-current={show === g ? "page" : undefined}
              className={cn(
                "inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-medium",
                show === g ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
              )}
            >
              {label}
            </Link>
          ))}
        </nav>
        {writable && addable.length ? <AddTargetButton planId={current.id} options={addable} /> : null}
      </div>

      {grouped.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          {show === "eksik" ? "Eksik yok. Harika!" : "Gösterilecek kalem yok."}
        </p>
      ) : (
        grouped.map(([category, items]) => (
          <section key={category} className="space-y-2" aria-labelledby={`cat-${category}`}>
            <h2 id={`cat-${category}`} className="flex items-baseline justify-between text-lg font-semibold">
              {category}
              <span className="text-sm font-normal text-muted-foreground">
                {items.filter((i) => i.gap <= 0).length}/{items.length}
              </span>
            </h2>
            <ul className="space-y-2">
              {items.map((t) => (
                <TargetRow key={t.catalogItemId} t={t} writable={writable} />
              ))}
            </ul>
          </section>
        ))
      )}

      {engine.rotation ? (
        <section className="space-y-2 rounded-2xl border p-4">
          <h2 className="flex items-center gap-2 font-semibold">
            <CalendarRange className="size-5" /> Döner kiler takvimi
          </h2>
          <p className="text-sm text-muted-foreground">{engine.rotation.note}</p>
          <p className="text-sm">
            Tahmini depolama hacmi: <span className="font-medium">{formatNumber(engine.rotation.storageLitres, 0)} L</span>
          </p>
          <div className="space-y-2">
            {engine.rotation.months.map((m) => {
              const [y, mo] = m.month.split("-").map(Number);
              return (
                <details key={m.month} className="rounded-lg border p-3">
                  <summary className="min-h-8 cursor-pointer text-sm font-medium">
                    {MONTHS[mo - 1]} {y} · {m.items.length} kalem
                  </summary>
                  <ul className="mt-2 space-y-1 text-sm">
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
        </section>
      ) : null}

      <p className="text-xs text-muted-foreground">{DISCLAIMER}</p>
    </div>
  );
}
