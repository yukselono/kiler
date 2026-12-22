/**
 * Dolu kavanoz göstergesi: logodaki kavanoz, içindekinin planın ne kadarına yettiğini gösterir. Boşken kesik çizgili
 * kırmızı kontur olur; anlam yalnızca renkte kalmaz, altında her zaman sayı ya da "Pil yok" gibi bir söz vardır.
 */
import { useId } from "react";
import { jar } from "@/lib/brand";
import type { JarView } from "@/lib/autonomy-view";
import { formatNumber } from "@/lib/i18n/tr";
import { cn } from "@/lib/utils";

const FILL: Record<JarView["key"], [string, string]> = {
  water: ["#C7B5FF", "#AB93F5"],
  food: ["#FFBDA3", "#FF9F7E"],
  cooking: ["#FFDD7A", "#F6C545"],
  light: ["#9FE6CB", "#6FD3AE"],
};

const BOTTOM = jar.body.y + jar.body.height;

function Glass({ view, className }: { view: JarView; className?: string }) {
  const clip = `${useId()}-kavanoz`;
  const empty = view.days <= 0;
  const y = BOTTOM - 10 - (jar.body.height - 32) * view.level;
  const wave = (d: number) => `M90 ${y + d}C150 ${y + d - 22} 212 ${y + d + 24} 268 ${y + d}S378 ${y + d - 22} 430 ${y + d}V470H90Z`;
  const ink = empty ? "var(--destructive)" : "var(--logo-ink)";
  return (
    <svg viewBox="124 92 264 356" className={className} aria-hidden>
      <clipPath id={clip}>
        <rect {...jar.body} />
      </clipPath>
      <rect {...jar.body} style={{ fill: "var(--logo-glass)" }} />
      {empty ? null : (
        <g clipPath={`url(#${clip})`}>
          <path d={wave(0)} fill={FILL[view.key][0]} />
          <path d={wave(44)} fill={FILL[view.key][1]} />
        </g>
      )}
      <rect {...jar.body} fill="none" strokeWidth={20} strokeDasharray={empty ? "34 26" : undefined} style={{ stroke: ink }} />
      <rect {...jar.lid} style={{ fill: ink }} />
    </svg>
  );
}

export function Jar({ view, size = "lg" }: { view: JarView; size?: "sm" | "lg" }) {
  const lg = size === "lg";
  return (
    <li className="min-w-0 text-center">
      <Glass view={view} className={cn("mx-auto mb-1.5 block", lg ? "h-19 w-full lg:h-26" : "h-12 w-full lg:h-16")} />
      <span
        className={cn(
          "block font-semibold tracking-tight whitespace-nowrap tabular-nums",
          lg ? "text-[clamp(1rem,4.9vw,1.25rem)]/tight lg:text-2xl/tight" : "text-[clamp(0.9375rem,4.2vw,1.0625rem)]/tight lg:text-xl/tight",
          view.days <= 0 && "text-destructive",
        )}
      >
        {view.days <= 0 ? view.emptyText : `${formatNumber(view.days, 1)} gün`}
      </span>
      <span className="block text-sm text-foreground/80">{view.label}</span>
    </li>
  );
}
