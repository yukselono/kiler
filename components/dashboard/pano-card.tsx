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

export function CardHead({ id, title, action }: { id: string; title: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2 flex min-h-7 items-center justify-between gap-3">
      <h2 id={id} className="text-[1.1875rem] leading-tight font-semibold tracking-tight">
        {title}
      </h2>
      {action}
    </div>
  );
}

/** Kart başlığındaki bağlantı: 48 px dokunma alanı, başlık satırını büyütmeden. */
export const headLink = "-my-2.5 inline-flex min-h-12 min-w-12 items-center justify-end gap-1 font-medium text-primary";
