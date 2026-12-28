import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Pano ve kesinti modunun ortak kartı: çerçevesiz beyaz yüzey, telefonda 16/20, geniş ekranda 24 px iç boşluk. */
export function PanoCard({ id, labelledBy, className, children }: { id?: string; labelledBy?: string; className?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={labelledBy} className={cn("rounded-[1.375rem] bg-card px-4 py-5 dark:border lg:p-6", className)}>
      {children}
    </section>
  );
}

/** Telefonda bir kartın bölümü, tablet ve masaüstünde kendi kartı (dış kart `md:contents` ile kaybolur). */
export const ownCardFromMd = "md:flex md:flex-col md:rounded-[1.375rem] md:bg-card md:px-4 md:py-5 dark:md:border lg:p-6";

/**
 * Yeni hanenin renkli başlangıç kartları ("İlk adımlar", "Stoğunuzu girin"). İç boşluk ve köşe PanoCard ile aynı; açık temada
 * çizgi yer kaplamaz, yazılar alttaki kartlarla aynı hizada başlar.
 */
export const startCard =
  "space-y-3 rounded-[1.375rem] bg-primary/10 p-4 ring-1 ring-primary/40 ring-inset md:py-5 lg:p-6 dark:border dark:border-primary/40 dark:ring-0";

export const cardTitle = "text-[1.1875rem] leading-tight font-semibold tracking-tight";

export function CardHead({ id, title, action }: { id: string; title: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2 flex min-h-7 items-center justify-between gap-3">
      <h2 id={id} className={cardTitle}>
        {title}
      </h2>
      {action}
    </div>
  );
}

/** Kart başlığındaki bağlantı: 48 px dokunma alanı, başlık satırını büyütmeden. */
export const headLink = "-my-2.5 inline-flex min-h-12 min-w-12 items-center justify-end gap-1 font-medium text-primary";
