/** Panonun öne çıkan kartı: su ve gıda kaç gün yeter, kavanozlar ve hazırlık skoru. */
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { Jar } from "@/components/app/jar";
import { autonomyJars, supplyHeadline, supplyNote } from "@/lib/autonomy-view";
import type { PlanAutonomy } from "@/lib/services/autonomy";

const pct = (v: number) => `%${Math.round(v * 100)}`;

export function SupplyHero({
  autonomy,
  plan,
  score,
}: {
  autonomy: PlanAutonomy | null;
  plan: { id: string };
  score: { score: number; criticalScore: number };
}) {
  const jars = autonomy ? autonomyJars(autonomy.result, autonomy.plan.days) : [];
  return (
    <section className="kiler-hero rounded-[1.375rem] px-4 pt-5 pb-2 md:flex md:flex-col md:[grid-area:hero] lg:px-6 lg:pt-6 lg:pb-3" aria-label="Hazırlık skoru">
      <h1 className="text-[1.75rem] leading-[1.15] font-semibold tracking-tight text-balance xl:text-4xl">
        {autonomy ? supplyHeadline(autonomy.result) : "Hazırlık durumu"}
      </h1>
      {autonomy ? <p className="mt-1">{supplyNote(autonomy.result, autonomy.plan.days)}</p> : null}
      {jars.length ? (
        <ul className="mt-5 grid gap-2 md:flex-1 md:content-center" style={{ gridTemplateColumns: `repeat(${jars.length}, minmax(0, 1fr))` }}>
          {jars.map((j) => (
            <Jar key={j.key} view={j} />
          ))}
        </ul>
      ) : null}
      <div className="mt-4 flex flex-wrap items-center gap-x-3 border-t border-foreground/15 pt-1 text-sm min-[380px]:gap-x-4 min-[380px]:text-[0.9375rem]">
        <span>
          Hazırlık <b className="font-semibold tabular-nums">{pct(score.score)}</b>
        </span>
        <span>
          Kritik kalemler <b className="font-semibold tabular-nums">{pct(score.criticalScore)}</b>
        </span>
        <Link href={`/plan?plan=${plan.id}`} className="ml-auto inline-flex min-h-12 min-w-12 items-center justify-end gap-1 font-medium">
          Plan <ArrowRight className="size-5" aria-hidden />
        </Link>
      </div>
    </section>
  );
}
