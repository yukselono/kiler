import type { ReactNode, Ref } from "react";
import { LogoMark } from "@/components/app/logo";
import { cn } from "@/lib/utils";

/**
 * Hata ve "bulunamadı" ekranlarının ortak görünümü. Etkileşimsizdir; düğmeler `children` olarak verilir
 * (hata sınırları istemci, not-found sunucu bileşenidir).
 */
export function ErrorScreen({
  eyebrow,
  title,
  description,
  reference,
  detail,
  children,
  className,
  logoId = "hata-logo",
  headingRef,
}: {
  /** Başlığın üstündeki kısa etiket (ör. "404") */
  eyebrow?: string;
  title: string;
  description: ReactNode;
  /** Sunucu günlüğüyle eşleştirmek için başvuru kodu (digest) */
  reference?: string;
  /** Yalnızca geliştirmede gösterilen hata ayrıntısı */
  detail?: string;
  children?: ReactNode;
  className?: string;
  logoId?: string;
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  return (
    <div className={cn("mx-auto flex w-full max-w-md flex-col items-center gap-4 px-2 py-10 text-center", className)}>
      <LogoMark className="h-24 w-auto" id={logoId} />
      {eyebrow ? <p className="font-mono text-sm font-medium tracking-widest text-muted-foreground">{eyebrow}</p> : null}
      <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold tracking-tight text-balance outline-none">
        {title}
      </h1>
      <div className="space-y-2 text-pretty text-muted-foreground">{description}</div>
      {children ? <div className="flex w-full flex-col gap-2 pt-2">{children}</div> : null}
      {reference ? (
        <p className="text-xs text-muted-foreground">
          Başvuru kodu: <code className="select-all rounded bg-muted px-1 py-0.5 font-mono text-foreground">{reference}</code>
          <span className="block pt-1">Sorun sürerse yardım isterken bu kodu paylaşın.</span>
        </p>
      ) : null}
      {detail ? (
        <pre className="max-h-48 w-full overflow-auto whitespace-pre-wrap rounded-lg border bg-muted p-3 text-left font-mono text-xs text-foreground">
          {detail}
        </pre>
      ) : null}
    </div>
  );
}
