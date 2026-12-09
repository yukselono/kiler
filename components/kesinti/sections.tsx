"use client";

/**
 * Kesinti modu bölümleri: özerklik özeti, yapılacaklar listesi, kişi başı günlük pay, önce tüketilecekler.
 */
import { CircleCheck, Droplets, Hourglass, ListChecks, Utensils } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { formatLotDate } from "@/lib/dates";
import type { AutonomyNeeds, AutonomyResult } from "@/lib/engine/autonomy";
import { formatNumber } from "@/lib/i18n/tr";
import type { TourData } from "@/lib/offline/hooks";
import { lotTitle } from "@/lib/offline/view";
import type { ChecklistSection } from "@/lib/outage/checklist";
import type { EatFirstEntry, EatFirstResult } from "@/lib/outage/plan";
import type { PetRation, RationLine } from "@/lib/outage/types";

const days = (d: number | null) => (d == null ? "—" : `${formatNumber(d, 1)} gün`);

export function AutonomySummary({ result }: { result: AutonomyResult }) {
  const shown = result.resources.filter((r) => r.applies);
  return (
    <section className="space-y-2 rounded-2xl border bg-card p-4" aria-labelledby="dayanma">
      <h2 id="dayanma" className="flex items-center gap-2 font-semibold">
        <Hourglass className="size-5" aria-hidden />
        Kaç gün dayanırız?
      </h2>
      {result.days != null ? (
        <p className="text-3xl font-semibold tabular-nums">
          {formatNumber(result.days, 1)} <span className="text-base font-normal">gün</span>
        </p>
      ) : null}
      <p className="text-sm">{result.reason}</p>
      <ul className="space-y-1 text-sm">
        {shown.map((r) => (
          <li key={r.key} className="flex items-center justify-between gap-2">
            <span>
              {r.label}
              {r.key === result.limiting ? <span className="ml-2 rounded-full bg-destructive px-2 py-0.5 text-xs font-semibold text-white">İlk biten</span> : null}
            </span>
            <span className="tabular-nums">{days(r.days)}</span>
          </li>
        ))}
      </ul>
      <details className="text-xs text-muted-foreground">
        <summary className="min-h-11 cursor-pointer py-2">Hesabın gerekçesi</summary>
        <ul className="space-y-1">
          {result.resources.map((r) => (
            <li key={r.key}>
              <span className="font-medium">{r.label}:</span> {r.reason}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

export function ChecklistView({
  sections,
  done,
  onToggle,
}: {
  sections: ChecklistSection[];
  done: string[];
  onToggle: (id: string, done: boolean) => void;
}) {
  const set = new Set(done);
  return (
    <section className="space-y-3" aria-labelledby="yapilacaklar">
      <h2 id="yapilacaklar" className="flex items-center gap-2 text-lg font-semibold">
        <ListChecks className="size-5" aria-hidden />
        Yapılacaklar
      </h2>
      {sections.map((s) => (
        <div key={s.type} className="space-y-1 rounded-2xl border bg-card p-3">
          <h3 className="px-1 font-medium">{s.title}</h3>
          <ul>
            {s.items.map((i) => {
              const checked = set.has(i.id);
              const id = `madde-${i.id}`;
              return (
                <li key={i.id}>
                  <label htmlFor={id} className="flex min-h-12 cursor-pointer items-start gap-3 rounded-lg px-1 py-2 hover:bg-muted">
                    <Checkbox id={id} checked={checked} onCheckedChange={(v) => onToggle(i.id, v === true)} className="mt-0.5 size-5" />
                    <span className={`text-sm ${checked ? "text-muted-foreground line-through" : ""} ${i.urgent && !checked ? "font-semibold" : ""}`}>
                      {i.urgent && !checked ? <span className="mr-1 text-destructive">Önemli:</span> : null}
                      {i.text}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}

export function RationView({ rations, pets, needs }: { rations: RationLine[]; pets: PetRation[]; needs: AutonomyNeeds }) {
  if (rations.length === 0 && pets.length === 0) return null;
  const totalWater = rations.reduce((s, r) => s + r.waterL, 0) + pets.reduce((s, p) => s + p.waterL, 0);
  const totalKcal = rations.reduce((s, r) => s + r.kcal, 0);
  return (
    <section className="space-y-2 rounded-2xl border bg-card p-4" aria-labelledby="gunluk-pay">
      <h2 id="gunluk-pay" className="font-semibold">
        Kişi başı günlük pay
      </h2>
      <table className="w-full text-sm">
        <caption className="sr-only">Kişi başına günlük içme suyu ve kalori</caption>
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            <th scope="col" className="py-1 font-medium">
              Kişi
            </th>
            <th scope="col" className="py-1 text-right font-medium">
              <Droplets className="mr-1 inline size-3.5" aria-hidden />
              Su
            </th>
            <th scope="col" className="py-1 text-right font-medium">
              <Utensils className="mr-1 inline size-3.5" aria-hidden />
              Kalori
            </th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rations.map((r) => (
            <tr key={r.personId}>
              <td className="py-2">
                <span className="font-medium">{r.nickname}</span> <span className="text-muted-foreground">({r.group})</span>
                {r.note ? <span className="block text-xs text-muted-foreground">{r.note}</span> : null}
              </td>
              <td className="py-2 text-right tabular-nums">{formatNumber(r.waterL, 2)} L</td>
              <td className="py-2 text-right tabular-nums">{r.kcal > 0 ? `${formatNumber(r.kcal, 0)} kcal` : "—"}</td>
            </tr>
          ))}
          {pets.map((p) => (
            <tr key={p.name}>
              <td className="py-2">
                <span className="font-medium">{p.name}</span> <span className="text-muted-foreground">(evcil hayvan)</span>
              </td>
              <td className="py-2 text-right tabular-nums">{formatNumber(p.waterL, 2)} L</td>
              <td className="py-2 text-right tabular-nums">{p.foodG > 0 ? `${formatNumber(p.foodG, 0)} g mama` : "—"}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t font-semibold">
            <td className="py-2">Hane toplamı</td>
            <td className="py-2 text-right tabular-nums">{formatNumber(totalWater, 2)} L</td>
            <td className="py-2 text-right tabular-nums">{formatNumber(totalKcal, 0)} kcal</td>
          </tr>
        </tfoot>
      </table>
      <p className="text-xs text-muted-foreground">
        İçme ve yemek suyu{needs.heat !== 1 ? " (yaz: sıcak hava payı dahil)" : ""}; kalori stres ve soğuk payı dahil. Su kesintisinde temizlik için kişi başı ayrıca yaklaşık{" "}
        {formatNumber(needs.persons > 0 ? needs.hygieneLPerDay / needs.persons : 0, 1)} L ayırın.
      </p>
    </section>
  );
}

const REASON_LABEL: Record<EatFirstEntry["reason"], string> = { opened: "Açıldı", STT: "SKT/STT", TETT: "TETT" };

export function EatFirstView({
  result,
  data,
  canEdit,
  onConsume,
}: {
  result: EatFirstResult;
  data: TourData;
  canEdit: boolean;
  onConsume: (lotId: string, title: string) => void;
}) {
  const titleOf = (lotId: string) => {
    const lot = data.lots.find((l) => l.id === lotId);
    if (!lot) return "Ürün";
    return lotTitle(data.catalogById.get(lot.catalogItemId) ?? null, lot.productId ? (data.productById.get(lot.productId) ?? null) : null);
  };
  const row = (e: EatFirstEntry, discard: boolean) => {
    const title = titleOf(e.lot.id);
    const full = data.lots.find((l) => l.id === e.lot.id);
    return (
      <li key={e.lot.id} className="flex items-center justify-between gap-2 py-2">
        <div className="min-w-0 text-sm">
          <div className="truncate font-medium">{title}</div>
          <div className={discard ? "text-destructive" : "text-muted-foreground"}>
            {REASON_LABEL[e.reason]}
            {e.expiry ? ` · ${formatLotDate(e.expiry)}` : ""}
            {e.daysLeft != null ? (e.daysLeft < 0 ? ` · ${-e.daysLeft} gün geçti` : e.daysLeft === 0 ? " · bugün" : ` · ${e.daysLeft} gün`) : ""}
            {full ? ` · ${formatNumber(full.quantity, 2)} ${full.unit}` : ""}
            {e.pastBestBefore ? " · tavsiye tarihi geçti, koklayıp bakarak tüketin" : ""}
          </div>
        </div>
        {canEdit && !discard ? (
          <button type="button" onClick={() => onConsume(e.lot.id, title)} className="min-h-12 shrink-0 rounded-xl border px-3 text-sm font-medium hover:bg-muted">
            1 tüketildi
          </button>
        ) : null}
      </li>
    );
  };
  return (
    <section className="space-y-2 rounded-2xl border bg-card p-4" aria-labelledby="once-tuket">
      <h2 id="once-tuket" className="flex items-center gap-2 font-semibold">
        <CircleCheck className="size-5" aria-hidden />
        Önce bunları tüketin
      </h2>
      <p className="text-xs text-muted-foreground">Sıra: açılmış olanlar, sonra son tüketim tarihi (STT) en yakın, sonra tavsiye edilen tarih (TETT) en yakın.</p>
      {result.entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">Tarihli gıda kaydı yok.</p>
      ) : (
        <ul className="divide-y">{result.entries.slice(0, 20).map((e) => row(e, false))}</ul>
      )}
      {result.entries.length > 20 ? <p className="text-xs text-muted-foreground">ve {result.entries.length - 20} lot daha.</p> : null}
      {result.discard.length ? (
        <details>
          <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium text-destructive">Tarihi geçmiş — yemeyin ({result.discard.length})</summary>
          <ul className="divide-y">{result.discard.map((e) => row(e, true))}</ul>
        </details>
      ) : null}
      {!canEdit ? <p className="text-xs text-muted-foreground">İzleyici rolündesiniz; tüketim kaydı yalnızca düzenleyiciler içindir.</p> : null}
    </section>
  );
}
