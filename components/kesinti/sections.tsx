"use client";

/**
 * Kesinti modu bölümleri: yapılacaklar, kavanozlar (özerklik), kişi başı günlük pay, önce yenecekler.
 */
import { BatteryCharging, Check } from "lucide-react";
import { Jar } from "@/components/app/jar";
import { CardHead, PanoCard } from "@/components/dashboard/pano-card";
import { autonomyJars } from "@/lib/autonomy-view";
import { formatLotDate } from "@/lib/dates";
import type { AutonomyNeeds, AutonomyResult } from "@/lib/engine/autonomy";
import { formatNumber } from "@/lib/i18n/tr";
import type { TourData } from "@/lib/offline/hooks";
import { lotTitle } from "@/lib/offline/view";
import type { OutageStep } from "@/lib/outage/checklist";
import type { EatFirstEntry, EatFirstResult } from "@/lib/outage/plan";
import type { PetRation, RationLine } from "@/lib/outage/types";
import { cn } from "@/lib/utils";

export function StepList({
  id,
  title,
  note,
  steps,
  urgent = false,
  onToggle,
}: {
  id: string;
  title: string;
  note?: string;
  steps: OutageStep[];
  urgent?: boolean;
  onToggle: (ids: string[], done: boolean) => void;
}) {
  return (
    <PanoCard labelledBy={id} className={urgent ? "border-2 border-destructive dark:border-2" : undefined}>
      <CardHead
        id={id}
        title={urgent ? <span className="text-destructive">{title}</span> : title}
        action={note ? <span className="text-sm text-muted-foreground tabular-nums">{note}</span> : null}
      />
      <ul className="divide-y">
        {steps.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              role="checkbox"
              aria-checked={s.done}
              onClick={() => onToggle(s.ids, !s.done)}
              className="grid min-h-15 w-full grid-cols-[2rem_1fr] items-start gap-3 py-3.5 text-left"
            >
              <span
                aria-hidden
                className={cn(
                  "flex size-8 items-center justify-center rounded-[0.625rem] border-2",
                  s.done ? "border-success bg-success text-success-foreground" : urgent ? "border-destructive" : "border-muted-foreground",
                )}
              >
                {s.done ? <Check className="size-5" strokeWidth={3} /> : null}
              </span>
              <span className="min-w-0">
                <span
                  className={cn(
                    "block pt-1",
                    urgent ? "text-xl/tight font-semibold" : "text-[1.0625rem]/snug font-medium",
                    s.done && "text-muted-foreground line-through decoration-1",
                  )}
                >
                  {s.text}
                </span>
                {s.detail ? <span className="mt-0.5 block text-[0.9375rem] text-muted-foreground">{s.detail}</span> : null}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </PanoCard>
  );
}

/** Kavanozlar + telefon şarjı; dokununca hesabın gerekçesi açılır. */
export function SupplyJars({
  result,
  charges,
  planDays,
  stockAt,
}: {
  result: AutonomyResult;
  /** Powerbankların verdiği tam telefon şarjı; powerbank yoksa null */
  charges: number | null;
  planDays?: number;
  stockAt: string | null;
}) {
  const jars = autonomyJars(result, planDays);
  const count = jars.length + (charges == null ? 0 : 1);
  if (count === 0) return null;
  return (
    <PanoCard labelledBy="dayanma" className="pb-2 lg:pb-3">
      <h2 id="dayanma" className="sr-only">
        Kaç gün dayanırız?
      </h2>
      <ul className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
        {jars.map((j) => (
          <Jar key={j.key} view={j} size="sm" />
        ))}
        {charges == null ? null : (
          <li className="min-w-0 text-center">
            <BatteryCharging className="mx-auto mb-1.5 block h-12 w-10 lg:h-16 lg:w-14" strokeWidth={1.5} aria-hidden />
            <span className="block text-[clamp(0.9375rem,4.2vw,1.0625rem)]/tight font-semibold tracking-tight whitespace-nowrap tabular-nums lg:text-xl/tight">
              {charges} şarj
            </span>
            <span className="block text-sm text-foreground/80">Telefon</span>
          </li>
        )}
      </ul>
      <details className="mt-3 border-t">
        <summary className="flex min-h-12 cursor-pointer items-center text-[0.9375rem] font-medium text-muted-foreground">Hesabın gerekçesi</summary>
        <div className="space-y-2 pb-3 text-sm text-muted-foreground">
          <p>{result.reason}</p>
          <ul className="space-y-2">
            {result.resources.map((r) => (
              <li key={r.key}>
                <span className="font-medium text-foreground">{r.label}:</span> {r.reason}
              </li>
            ))}
          </ul>
          {stockAt ? <p>{stockAt}</p> : null}
        </div>
      </details>
    </PanoCard>
  );
}

export function RationView({ rations, pets, needs }: { rations: RationLine[]; pets: PetRation[]; needs: AutonomyNeeds }) {
  if (rations.length === 0 && pets.length === 0) return null;
  const totalWater = rations.reduce((s, r) => s + r.waterL, 0) + pets.reduce((s, p) => s + p.waterL, 0);
  const totalKcal = rations.reduce((s, r) => s + r.kcal, 0);
  const num = "py-2.5 pl-3 text-right tabular-nums whitespace-nowrap";
  return (
    <PanoCard labelledBy="gunluk-pay">
      <CardHead id="gunluk-pay" title="Kişi başı günlük pay" />
      <table className="w-full">
        <caption className="sr-only">Kişi başına günlük içme suyu ve kalori</caption>
        <thead>
          <tr className="text-sm text-muted-foreground">
            <th scope="col" className="pb-2 text-left font-normal">
              Kişi
            </th>
            <th scope="col" className="pb-2 text-right font-normal">
              Su
            </th>
            <th scope="col" className="pb-2 text-right font-normal">
              Yemek
            </th>
          </tr>
        </thead>
        <tbody className="divide-y border-y">
          {rations.map((r) => (
            <tr key={r.personId}>
              <td className="py-2.5">
                {r.nickname} <span className="text-sm text-muted-foreground">{r.group}</span>
                {r.note ? <span className="block text-sm text-muted-foreground">{r.note}</span> : null}
              </td>
              <td className={num}>{formatNumber(r.waterL, 2)} L</td>
              <td className={num}>{r.kcal > 0 ? `${formatNumber(r.kcal, 0)} kcal` : "—"}</td>
            </tr>
          ))}
          {pets.map((p) => (
            <tr key={p.name}>
              <td className="py-2.5">
                {p.name} <span className="text-sm text-muted-foreground">evcil hayvan</span>
              </td>
              <td className={num}>{formatNumber(p.waterL, 2)} L</td>
              <td className={num}>{p.foodG > 0 ? `${formatNumber(p.foodG, 0)} g mama` : "—"}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="font-semibold">
            <td className="py-2.5">Toplam</td>
            <td className={num}>{formatNumber(totalWater, 2)} L</td>
            <td className={num}>{formatNumber(totalKcal, 0)} kcal</td>
          </tr>
        </tfoot>
      </table>
      <p className="mt-1 text-sm text-muted-foreground">
        İçme ve yemek suyu{needs.heat !== 1 ? " (yaz: sıcak hava payı dahil)" : ""}; kalori stres ve soğuk payı dahil. Su kesintisinde temizlik için kişi başı ayrıca yaklaşık{" "}
        {formatNumber(needs.persons > 0 ? needs.hygieneLPerDay / needs.persons : 0, 1)} L ayırın.
      </p>
    </PanoCard>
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
      <li key={e.lot.id} className="flex min-h-16 items-center justify-between gap-3 py-2.5">
        <div className="min-w-0">
          <div className="leading-snug font-medium break-words">{title}</div>
          <div className={cn("text-sm", discard ? "text-destructive" : "text-muted-foreground")}>
            {full ? `${formatNumber(full.quantity, 2)} ${full.unit} · ` : ""}
            {REASON_LABEL[e.reason]}
            {e.expiry ? ` ${formatLotDate(e.expiry)}` : ""}
            {e.daysLeft != null ? (e.daysLeft < 0 ? `, ${-e.daysLeft} gün geçti` : e.daysLeft === 0 ? ", bugün" : `, ${e.daysLeft} gün`) : ""}
            {e.pastBestBefore ? "; koklayıp bakarak yiyin" : ""}
          </div>
        </div>
        {canEdit && !discard ? (
          <button
            type="button"
            onClick={() => onConsume(e.lot.id, title)}
            aria-label={`1 yedik: ${title}`}
            className="min-h-12 shrink-0 rounded-lg bg-secondary px-4 font-medium text-secondary-foreground hover:bg-secondary/80"
          >
            1 yedik
          </button>
        ) : null}
      </li>
    );
  };
  const first = result.entries.slice(0, 5);
  const rest = result.entries.slice(5, 25);
  const hidden = result.entries.length - first.length - rest.length;
  const summary = "flex min-h-12 cursor-pointer items-center font-medium";
  return (
    <PanoCard labelledBy="once-tuket">
      <CardHead id="once-tuket" title="Önce bunları yiyin" />
      {first.length === 0 ? <p className="text-muted-foreground">Tarihli gıda kaydı yok.</p> : <ul className="divide-y">{first.map((e) => row(e, false))}</ul>}
      {rest.length ? (
        <details className="border-t">
          <summary className={`${summary} text-primary`}>Sonraki {rest.length} ürün</summary>
          <ul className="divide-y">{rest.map((e) => row(e, false))}</ul>
          {hidden > 0 ? <p className="py-2 text-sm text-muted-foreground">ve {hidden} lot daha.</p> : null}
        </details>
      ) : null}
      {result.discard.length ? (
        <details className="border-t">
          <summary className={`${summary} text-destructive`}>Tarihi geçmiş, yemeyin ({result.discard.length})</summary>
          <ul className="divide-y">{result.discard.map((e) => row(e, true))}</ul>
        </details>
      ) : null}
      <p className="mt-1 text-sm text-muted-foreground">
        Sıra: açılmış olanlar, sonra tarihi en yakın olanlar (önce STT, sonra TETT).
        {!canEdit ? " İzleyici rolündesiniz; tüketimi yalnızca düzenleyiciler kaydeder." : ""}
      </p>
    </PanoCard>
  );
}
