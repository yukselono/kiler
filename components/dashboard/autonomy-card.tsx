import Link from "next/link";
import { ProgressBar } from "@/components/app/score";
import { CardHead, PanoCard } from "@/components/dashboard/pano-card";
import { daysText } from "@/lib/autonomy-view";
import type { AutonomyResource } from "@/lib/engine/autonomy";
import { formatNumber } from "@/lib/i18n/tr";
import type { PlanAutonomy } from "@/lib/services/autonomy";

const days = (d: number | null) => (d == null ? "—" : daysText(d));

type LotNames = ReadonlyMap<string, { title: string; receiptText: string | null; quantity: number; unit: string }>;

/** Gıda gününü en çok uzatan kayıtlar: fazladan sıfır ya da yanlış birim burada göze çarpar. */
function TopLots({ top, lots }: { top: NonNullable<AutonomyResource["top"]>; lots: LotNames }) {
  const rows = top.flatMap((t) => (lots.has(t.lotId) ? [{ ...t, lot: lots.get(t.lotId)! }] : []));
  if (!rows.length) return null;
  return (
    <div className="pt-2" data-testid="food-top">
      <p className="font-medium">En çok kalori sayılan kayıtlar</p>
      <p className="text-sm text-muted-foreground">Paket ağırlığı ve kalori tahmindir. Miktarı yanlış görünen varsa dokunup düzeltin.</p>
      <ul className="mt-1 divide-y">
        {rows.map((r) => (
          <li key={r.lotId}>
            <Link href={`/envanter/${r.lotId}`} className="flex min-h-12 items-center justify-between gap-3 py-2 hover:underline">
              <span className="min-w-0">
                <span className="block">{r.lot.receiptText ?? r.lot.title}</span>
                <span className="block text-sm text-muted-foreground tabular-nums">
                  {formatNumber(r.lot.quantity, 2)} {r.lot.unit} ≈ {formatNumber(r.amount, 0)} kcal
                </span>
              </span>
              <span className="shrink-0 tabular-nums">{days(r.days)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Miktarı gerçek görünmediği için sayılmayan gıdalar: hangisi olduğu ve ne yapılacağı. Yoksa hiç görünmez. */
export function implausibleFoods(rows: PlanAutonomy[], lots: LotNames) {
  const list = rows[0]?.result.resources.find((r) => r.key === "food")?.implausible ?? [];
  return list.flatMap((t) => (lots.has(t.lotId) ? [{ ...t, lot: lots.get(t.lotId)! }] : []));
}

export function ImplausibleFoods({ rows, lots, className }: { rows: PlanAutonomy[]; lots: LotNames; className?: string }) {
  const found = implausibleFoods(rows, lots);
  if (!found.length) return null;
  return (
    <PanoCard labelledBy="gida-kontrol" className={className}>
      <CardHead id="gida-kontrol" title={found.length === 1 ? "Bir gıdanın miktarı yanlış görünüyor" : `${found.length} gıdanın miktarı yanlış görünüyor`} />
      <p className="text-muted-foreground">Gıda gününe katılmadı. Dokunup miktarı ya da birimi düzeltin.</p>
      <ul className="mt-1 divide-y" data-testid="food-implausible">
        {found.map((r) => (
          <li key={r.lotId}>
            <Link href={`/envanter/${r.lotId}`} className="flex min-h-12 items-center justify-between gap-3 py-2 hover:underline">
              <span className="min-w-0">{r.lot.receiptText ?? r.lot.title}</span>
              <span className="shrink-0 font-medium tabular-nums">
                {formatNumber(r.lot.quantity, 2)} {r.lot.unit}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </PanoCard>
  );
}

function ResourceRow({ r, planDays, lots }: { r: AutonomyResource; planDays: number; lots: LotNames }) {
  return (
    <li className="space-y-1">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-medium">
          {r.label}
          {!r.applies ? <span className="ml-1.5 text-sm font-normal text-muted-foreground">(bu senaryoda gerekmez)</span> : null}
        </span>
        <span className="shrink-0 tabular-nums">{days(r.days)}</span>
      </div>
      {r.days != null ? <ProgressBar value={Math.min(1, r.days / Math.max(1, planDays))} /> : null}
      <p className="text-sm leading-relaxed text-muted-foreground">{r.reason}</p>
      {r.top?.length ? <TopLots top={r.top} lots={lots} /> : null}
    </li>
  );
}

/** Pano, "Kaç gün dayanırız?" ayrıntısı: ana planın kaynak kaynak gerekçesi, diğer planlar tek satır. */
export function AutonomyDetails({ rows, lots }: { rows: PlanAutonomy[]; lots: LotNames }) {
  if (rows.length === 0) return null;
  const [main, ...others] = rows;
  return (
    <div className="space-y-4">
      <p>
        <span className="font-medium">{main.plan.name}:</span> {main.result.reason}
      </p>
      <ul className="space-y-4">
        {main.result.resources.map((res) => (
          <ResourceRow key={res.key} r={res} planDays={main.plan.days} lots={lots} />
        ))}
      </ul>
      {others.length ? (
        <ul className="divide-y border-t">
          {others.map((o) => (
            <li key={o.plan.id}>
              <Link href={`/plan?plan=${o.plan.id}`} className="flex min-h-12 items-center justify-between gap-3 hover:underline">
                <span className="min-w-0">{o.plan.name}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {days(o.result.days)}
                  {o.result.limiting ? ` · ${o.result.resources.find((x) => x.key === o.result.limiting)?.label.toLocaleLowerCase("tr-TR")}` : ""}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="text-sm text-muted-foreground">Hesap: tarihi geçmemiş stok ÷ hanenin günlük ihtiyacı.</p>
    </div>
  );
}
