import { brandColors, jar, markViewBox } from "@/lib/brand";
import { cn } from "@/lib/utils";

/**
 * Kiler logosu (kavanoz). Kontur ve cam rengi temaya uyar (globals.css: --logo-ink, --logo-glass, --logo-stripe).
 * `animated`: içerik hafifçe dalgalanır, parıltı yanıp söner (azaltılmış hareket tercihinde durur).
 * Aynı sayfada birden çok logo varsa her birine ayrı `id` verin (kırpma yolu kimliği).
 */
export function LogoMark({
  className,
  animated = false,
  title,
  id = "kiler-logo",
}: {
  className?: string;
  animated?: boolean;
  title?: string;
  id?: string;
}) {
  const clip = `${id}-jar`;
  return (
    <svg
      viewBox={markViewBox}
      className={cn("shrink-0", animated && "kiler-logo-animated", className)}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <clipPath id={clip}>
        <rect {...jar.body} />
      </clipPath>
      <rect {...jar.body} style={{ fill: "var(--logo-glass)" }} />
      <g clipPath={`url(#${clip})`}>
        {jar.waves.map((w, i) => (
          <path key={w.d} className="kiler-logo-wave" style={{ animationDelay: `${i * -1.3}s` }} fill={w.fill} d={w.d} />
        ))}
        <path d={jar.highlight} stroke="#fff" strokeWidth={16} strokeLinecap="round" opacity={0.85} />
      </g>
      <rect {...jar.body} fill="none" strokeWidth={jar.stroke} style={{ stroke: "var(--logo-ink)" }} />
      <rect {...jar.lid} style={{ fill: "var(--logo-ink)" }} />
      <rect {...jar.lidStripe} opacity={0.9} style={{ fill: "var(--logo-stripe)" }} />
      <g transform={`translate(${jar.sparkle.x} ${jar.sparkle.y})`}>
        <path
          className="kiler-logo-sparkle"
          d={jar.sparkle.d}
          fill={brandColors.butter}
          strokeWidth={9}
          strokeLinejoin="round"
          style={{ stroke: "var(--logo-ink)" }}
        />
      </g>
    </svg>
  );
}
