import { ChevronLeft, Eye } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";

/** Kart: çerçevesiz beyaz yüzey, telefonda 16, geniş ekranda 24 px iç boşluk (PanoCard ile aynı). */
export const settingsCard = "rounded-[1.375rem] bg-card p-4 dark:border lg:p-6";
/** Kayıt listesi: tek yüzeyde ince çizgili satırlar */
export const settingsList = "divide-y overflow-hidden rounded-[1.375rem] bg-card empty:hidden dark:border";
/** Açıklama kutusu */
export const settingsNote = "rounded-[1.375rem] bg-muted p-4 text-sm text-muted-foreground lg:px-6";
/** Henüz kayıt yokken */
export const settingsEmpty = "mb-3 rounded-[1.375rem] border border-dashed p-4 text-sm text-muted-foreground";
/** Geniş ekranda iki eşit sütun; telefonda sırayla alt alta */
export const settingsColumns = "lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-5 [&>*]:min-w-0";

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
      {description ? <p className="max-w-prose text-sm text-muted-foreground">{description}</p> : null}
    </header>
  );
}

/** İzleyici rolündeki üyeye gösterilir. */
export function ReadonlyNotice({ children }: { children?: ReactNode }) {
  return (
    <p className="mb-4 flex items-start gap-2 rounded-[1.375rem] bg-muted p-4 text-sm text-muted-foreground">
      <Eye className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children ?? "İzleyici olarak bu bilgileri görebilirsiniz; değiştirmek için hane sahibinden düzenleyici rolü isteyin."}</span>
    </p>
  );
}

/** Bölüm başlığı */
export function SectionTitle({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <h2 id={id} className="mb-2 mt-6 px-1 text-[1.1875rem] leading-tight font-semibold tracking-tight">
      {children}
    </h2>
  );
}

/** Alt sayfa verisi yüklenirken */
export function SettingsSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-live="polite">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-20 w-full rounded-[1.375rem]" />
      ))}
    </div>
  );
}
