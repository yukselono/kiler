import { ArrowLeft, CircleHelp, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { ProgressBar } from "@/components/app/score";
import { AddMonthToListButton, MonthlyBudgetForm, PriceEstimateInput } from "@/components/plan/budget-controls";
import { Button } from "@/components/ui/button";
import { canWrite, requireMember } from "@/lib/dal";
import { formatMonthLong, todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { formatMoney, formatNumber, priorityLabel } from "@/lib/i18n/tr";
import type { BudgetLine } from "@/lib/plan/budget";
import { getBudgetPlan } from "@/lib/services/budget";
import { loadHouseholdModel, primaryPlan } from "@/lib/services/model";

export const metadata: Metadata = { title: "Bütçeyle tamamlama" };

const pct = (x: number) => `%${formatNumber(Math.floor(x * 100), 0)}`;
const SOURCE_LABEL = { order: "son sipariş", estimate: "tahmininiz" } as const;

export default async function BudgetPage({ searchParams }: PageProps<"/plan/butce">) {
  const ctx = await requireMember("/plan/butce");
  const sp = await searchParams;
  const writable = canWrite(ctx.role);
  const today = todayInTz(ctx.household.timezone);
  const model = await loadHouseholdModel(db, ctx.householdId);
  const requested = typeof sp.plan === "string" ? sp.plan : null;
  const current = model.plans.find((p) => p.id === requested) ?? primaryPlan(model);

  const header = (
    <PageHeader
      title="Bütçeyle tamamlama"
      description="Aylık bütçenizle eksikleri hangi sırayla tamamlayacağınızı gösterir: önce Kritik kalemler, sonra bir günlük karşılaması en ucuz olanlar."
      action={
        <Button asChild variant="ghost" className="h-11 px-2">
          <Link href={current ? `/plan?plan=${current.id}` : "/plan"}>
            <ArrowLeft /> Plan
          </Link>
        </Button>
      }
    />
  );
  if (!current) {
    return (
      <div className="space-y-4">
        {header}
        <p className="text-muted-foreground">Henüz bir plan yok.</p>
      </div>
    );
  }

  const { monthlyBudget, lines, result } = await getBudgetPlan(db, model, current, today);
  const needs = lines.filter((l) => l.gap > 0);
  const priced = needs.filter((l) => l.unitPrice != null);
  const thisMonth = result?.months[0]?.month === today.slice(0, 7) ? result.months[0] : null;

  const priceRow = (l: BudgetLine) => (
    <li key={l.catalogItemId} className="flex flex-wrap items-center justify-between gap-2 py-2">
      <div className="min-w-0 text-sm">
        <div className="font-medium">{l.name}</div>
        <div className="text-xs text-muted-foreground">
          {priorityLabel[l.priority]} · eksik {formatNumber(l.gap, 2)} {l.unit} · birim: {l.buyUnitLabel}
          {l.unitPrice != null && l.priceSource ? ` · ${formatMoney(l.unitPrice)} (${SOURCE_LABEL[l.priceSource]})` : ""}
        </div>
      </div>
      {writable && l.priceSource !== "order" ? (
        <PriceEstimateInput
          householdId={ctx.householdId}
          catalogItemId={l.catalogItemId}
          itemName={l.name}
          unitLabel={l.buyUnitLabel}
          initial={l.priceSource === "estimate" ? l.unitPrice : null}
        />
      ) : null}
    </li>
  );

  return (
    <div className="space-y-5">
      {header}

      <section className="space-y-3 rounded-2xl border bg-card p-4" aria-labelledby="butce-ayar">
        <h2 id="butce-ayar" className="flex items-center gap-2 font-semibold">
          <Wallet className="size-5" aria-hidden /> {current.name}
        </h2>
        {writable ? (
          <MonthlyBudgetForm householdId={ctx.householdId} initial={monthlyBudget} />
        ) : (
          <p className="text-sm">Aylık bütçe: {monthlyBudget ? formatMoney(monthlyBudget) : "girilmemiş"}</p>
        )}
        <p className="text-xs text-muted-foreground">
          Fiyatlar son siparişlerinizden (tutar girildiyse) ya da sizin tahmininizden alınır; fiyatı bilinmeyen kalemler hesaba katılmaz. Ay içinde
          harcanmayan bütçe sonraki aya devretmez.
        </p>
      </section>

      {!result ? (
        <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          {monthlyBudget ? "" : "Planı görmek için aylık bütçe girin. "}
          {needs.length === 0 ? "Bu plandaki tüm hedefler tamam." : `Bu planda ${needs.length} eksik kalem var; ${priced.length} kalemin fiyatı biliniyor.`}
        </p>
      ) : (
        <>
          <section className="space-y-2 rounded-2xl border bg-card p-4" aria-labelledby="butce-ozet">
            <h2 id="butce-ozet" className="font-semibold">
              Özet
            </h2>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-muted-foreground">Bugünkü hazırlık</dt>
                <dd className="font-semibold tabular-nums">{pct(result.startScore)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Plan sonunda</dt>
                <dd className="font-semibold tabular-nums">{pct(result.months.at(-1)?.score ?? result.startScore)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Süre</dt>
                <dd className="font-semibold tabular-nums">{result.months.length ? `${result.months.length} ay` : "—"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Fiyatı bilinen eksikler</dt>
                <dd className="font-semibold tabular-nums">{formatMoney(result.totalCost)}</dd>
              </div>
            </dl>
            {result.truncated ? <p className="text-sm">Plan 36 ayı aşıyor; ilk 36 ay gösteriliyor. Bütçeyi artırmayı ya da hedefleri gözden geçirmeyi düşünün.</p> : null}
          </section>

          {result.months.length === 0 ? (
            <p className="text-sm text-muted-foreground">Fiyatı bilinen ve bütçeye sığan eksik kalem yok.</p>
          ) : (
            <ol className="space-y-3" aria-label="Aylık alım planı">
              {result.months.map((m) => (
                <li key={m.month}>
                  <section className="space-y-3 rounded-2xl border bg-card p-4" aria-labelledby={`ay-${m.month}`}>
                    <div className="flex items-baseline justify-between gap-2">
                      <h2 id={`ay-${m.month}`} className="font-semibold">
                        {formatMonthLong(m.month)}
                        {m === thisMonth ? <span className="ml-2 text-sm font-normal text-muted-foreground">(bu ay)</span> : null}
                      </h2>
                      <span className="shrink-0 font-semibold tabular-nums">{formatMoney(m.total)}</span>
                    </div>
                    <ul className="divide-y text-sm">
                      {m.purchases.map((p) => (
                        <li key={p.catalogItemId} className="flex items-start justify-between gap-2 py-2">
                          <span className="min-w-0">
                            <span className="font-medium">{p.name}</span>
                            <span className="block text-xs text-muted-foreground">
                              {priorityLabel[p.priority]} · {formatNumber(p.units, 0)} × {p.buyUnitLabel}
                              {p.completes ? " · hedef tamamlanır" : ""}
                            </span>
                          </span>
                          <span className="shrink-0 tabular-nums">{formatMoney(p.cost)}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="space-y-1">
                      <div className="flex justify-between text-xs text-muted-foreground">
                        <span>Ay sonunda hazırlık</span>
                        <span className="tabular-nums">
                          {pct(m.score)} · Kritik {pct(m.criticalScore)}
                        </span>
                      </div>
                      <ProgressBar value={m.score} />
                    </div>
                    {m === thisMonth && writable ? <AddMonthToListButton householdId={ctx.householdId} planId={current.id} /> : null}
                  </section>
                </li>
              ))}
            </ol>
          )}

          {result.overBudget.length ? (
            <section className="space-y-2 rounded-2xl border bg-card p-4" aria-labelledby="butce-asan">
              <h2 id="butce-asan" className="font-semibold">
                Bir birimi aylık bütçeyi aşanlar
              </h2>
              <ul className="divide-y">{result.overBudget.map(priceRow)}</ul>
            </section>
          ) : null}
        </>
      )}

      {needs.some((l) => l.unitPrice == null) ? (
        <section className="space-y-2 rounded-2xl border bg-card p-4" aria-labelledby="fiyat-bilinmiyor">
          <h2 id="fiyat-bilinmiyor" className="flex items-center gap-2 font-semibold">
            <CircleHelp className="size-5" aria-hidden /> Fiyat bilinmiyor
          </h2>
          <p className="text-sm text-muted-foreground">
            Bu kalemler bütçe hesabına girmiyor. {writable ? "Bir birim için tahmini fiyat girerseniz plana eklenir." : ""}
          </p>
          <ul className="divide-y">{needs.filter((l) => l.unitPrice == null).map(priceRow)}</ul>
        </section>
      ) : null}

      {priced.length ? (
        <details className="rounded-2xl border bg-card">
          <summary className="flex min-h-12 cursor-pointer items-center px-4 font-semibold">Kullanılan fiyatlar ({priced.length})</summary>
          <ul className="divide-y px-4 pb-2">{priced.map(priceRow)}</ul>
        </details>
      ) : null}
    </div>
  );
}
