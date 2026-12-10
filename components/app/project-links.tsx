import { ArrowUpRight } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const SOURCE_REPO_URL = "https://github.com/yukselono/kiler";
/** Aynı geliştiricinin kuzey ışıkları (aurora) tahmin sitesi; rozet her 10 dakikada NOAA verisiyle yenilenir. */
const CHASING_PINK_URL = "https://chasing.pink/forecast";
const KP_BADGE_SRC = "https://chasing.pink/api/badge";

/** GitHub işareti (lucide marka simgelerini içermez). */
export function GitHubMark({ className, ...props }: ComponentProps<"svg">) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden className={className} {...props}>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

const card =
  "group flex min-h-16 items-center gap-3 rounded-2xl border bg-card px-4 py-3 transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/** Ayarlar sayfasının altı: açık kaynak depo ve diğer sitemiz (canlı Kp endeksi rozetiyle). */
export function ProjectLinks({ className }: { className?: string }) {
  return (
    <section aria-label="Projeler" className={cn("grid gap-3 sm:grid-cols-2", className)}>
      <a href={SOURCE_REPO_URL} target="_blank" rel="noopener noreferrer" className={card}>
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-foreground text-background">
          <GitHubMark className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium">Kiler açık kaynak</span>
          <span className="block truncate text-sm text-muted-foreground">github.com/yukselono/kiler</span>
        </span>
        <ArrowUpRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden />
      </a>
      <a href={CHASING_PINK_URL} target="_blank" rel="noopener noreferrer" className={card}>
        <span className="min-w-0 flex-1 space-y-1.5">
          <span className="block text-xs font-medium tracking-wide text-muted-foreground uppercase">Diğer sitemiz</span>
          <span className="block font-medium">Chasing Pink · kuzey ışıkları tahmini</span>
          {/* Dış SVG rozet (betik yok); next/image dış SVG'yi işlemediği için düz img. Kaynak sayfa bilgisi gönderilmez. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={KP_BADGE_SRC}
            alt="Canlı Kp endeksi — chasing.pink"
            width={188}
            height={36}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="block h-9 w-auto"
          />
        </span>
        <ArrowUpRight className="size-4 shrink-0 self-start text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden />
      </a>
    </section>
  );
}
