import { ArrowRight, BatteryCharging, Droplets, Flame, Hourglass, Utensils } from "lucide-react";
import Link from "next/link";
import type { ComponentType } from "react";
import { ProgressBar } from "@/components/app/score";
import type { AutonomyResource, AutonomyResourceKey } from "@/lib/engine/autonomy";
import { formatNumber } from "@/lib/i18n/tr";
import type { PlanAutonomy } from "@/lib/services/autonomy";

const ICON: Record<AutonomyResourceKey, ComponentType<{ className?: string; "aria-hidden"?: boolean }>> = {
  water: Droplets,
  food: Utensils,
  cooking: Flame,
  power: BatteryCharging,
};

const days = (d: number | null) => (d == null ? "—" : `${formatNumber(d, 1)} gün`);

function ResourceRow({ r, planDays, limiting }: { r: AutonomyResource; planDays: number; limiting: boolean }) {
  const Icon = ICON[r.key];
  return (
    <li className={limiting ? "rounded-xl border-2 border-destructive/60 p-2" : "p-2"}>
      <details>
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2">
          <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="flex items-center justify-between gap-2 text-sm">
              <span className="font-medium">
                {r.label}
                {limiting ? (
                  <span className="ml-2 rounded-full bg-destructive px-2 py-0.5 text-xs font-semibold text-white">İlk biten</span>
                ) : null}
                {!r.applies ? <span className="ml-2 text-xs font-normal text-muted-foreground">(bu senaryoda gerekmez)</span> : null}
              </span>
              <span className="shrink-0 tabular-nums">{days(r.days)}</span>
            </span>
            {r.days != null ? <ProgressBar value={Math.min(1, r.days / Math.max(1, planDays))} /> : null}
          </span>
        </summary>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{r.reason}</p>
      </details>
    </li>
  );
}

/** Pano kartı: "Kaç gün dayanırız?" — ana plan ayrıntılı, diğer planlar tek satır. */
export function AutonomyCard({ rows }: { rows: PlanAutonomy[] }) {
  if (rows.length === 0) return null;
  const [main, ...others] = rows;
  const r = main.result;
  return (
    <section className="space-y-3 rounded-2xl border bg-card p-4" aria-labelledby="ozerklik">
      <div className="flex items-center justify-between gap-2">
        <h2 id="ozerklik" className="flex items-center gap-2 font-semibold">
          <Hourglass className="size-5" aria-hidden />
          Kaç gün dayanırız?
        </h2>
        <Link href={`/plan?plan=${main.plan.id}`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary">
          Plan <ArrowRight className="size-4" aria-hidden />
        </Link>
      </div>
      <p className="text-sm">
        <span className="text-muted-foreground">{main.plan.name}: </span>
        {r.days != null ? <span className="text-2xl font-semibold tabular-nums">{formatNumber(r.days, 1)} gün</span> : null}
      </p>
      <p className={r.meetsPlan ? "text-sm text-muted-foreground" : "text-sm font-medium text-destructive"}>{r.reason}</p>
      <ul className="space-y-1">
        {r.resources.map((res) => (
          <ResourceRow key={res.key} r={res} planDays={main.plan.days} limiting={res.key === r.limiting} />
        ))}
      </ul>
      {others.length ? (
        <ul className="space-y-1 border-t pt-2 text-sm">
          {others.map((o) => (
            <li key={o.plan.id}>
              <Link href={`/plan?plan=${o.plan.id}`} className="flex min-h-11 items-center justify-between gap-2 rounded-lg px-1 hover:bg-muted">
                <span className="min-w-0 truncate">{o.plan.name}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {days(o.result.days)}
                  {o.result.limiting ? ` · ${o.result.resources.find((x) => x.key === o.result.limiting)?.label.toLocaleLowerCase("tr-TR")}` : ""}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="text-xs text-muted-foreground">Tarihi geçmemiş stok ÷ hanenin günlük ihtiyacı. Satıra dokunun: hesabın gerekçesi.</p>
    </section>
  );
}
