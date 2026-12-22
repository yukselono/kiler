import Link from "next/link";
import { ProgressBar } from "@/components/app/score";
import type { AutonomyResource } from "@/lib/engine/autonomy";
import { formatNumber } from "@/lib/i18n/tr";
import type { PlanAutonomy } from "@/lib/services/autonomy";

const days = (d: number | null) => (d == null ? "—" : `${formatNumber(d, 1)} gün`);

function ResourceRow({ r, planDays }: { r: AutonomyResource; planDays: number }) {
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
    </li>
  );
}

/** Pano, "Kaç gün dayanırız?" ayrıntısı: ana planın kaynak kaynak gerekçesi, diğer planlar tek satır. */
export function AutonomyDetails({ rows }: { rows: PlanAutonomy[] }) {
  if (rows.length === 0) return null;
  const [main, ...others] = rows;
  return (
    <div className="space-y-4">
      <p>
        <span className="font-medium">{main.plan.name}:</span> {main.result.reason}
      </p>
      <ul className="space-y-4">
        {main.result.resources.map((res) => (
          <ResourceRow key={res.key} r={res} planDays={main.plan.days} />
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
