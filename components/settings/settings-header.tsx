import { ChevronLeft, Eye } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";

/** Ayarlar alt sayfası başlığı: geri bağlantısı, başlık, açıklama. */
export function SettingsHeader({
  title,
  description,
  back = { href: "/ayarlar", label: "Ayarlar" },
}: {
  title: string;
  description?: ReactNode;
  back?: { href: string; label: string };
}) {
  return (
    <header className="mb-5 space-y-2">
      <Link
        href={back.href}
        className="-ml-2 inline-flex min-h-12 items-center gap-1 rounded-lg px-2 text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="size-5" aria-hidden />
        {back.label}
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
    </header>
  );
}

/** İzleyici rolündeki üyeye gösterilir. */
export function ReadonlyNotice({ children }: { children?: ReactNode }) {
  return (
    <p className="mb-4 flex items-start gap-2 rounded-xl border bg-muted/40 p-3 text-sm text-muted-foreground">
      <Eye className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children ?? "İzleyici olarak bu bilgileri görebilirsiniz; değiştirmek için hane sahibinden düzenleyici rolü isteyin."}</span>
    </p>
  );
}

/** Bölüm başlığı */
export function SectionTitle({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <h2 id={id} className="mb-2 mt-6 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
      {children}
    </h2>
  );
}

/** Alt sayfa verisi yüklenirken */
export function SettingsSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-live="polite">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-20 w-full rounded-2xl" />
      ))}
    </div>
  );
}
