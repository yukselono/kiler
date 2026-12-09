"use client";

import { Printer } from "lucide-react";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function labelsUrl(ids?: string[]): string {
  return ids?.length ? `/api/labels?ids=${ids.map(encodeURIComponent).join(",")}` : "/api/labels";
}

/** Ana ekrana eklenmiş uygulama (iOS'ta yeni pencere oturum çerezini paylaşmaz). */
function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** PDF'i uygulamanın kendi oturumuyla indirir. */
async function downloadLabels(ids?: string[]) {
  const res = await fetch(labelsUrl(ids), { credentials: "same-origin" });
  if (!res.ok) {
    const text = res.headers.get("content-type")?.startsWith("text/plain") ? await res.text() : "";
    throw new Error(text || "Etiketler hazırlanamadı. Tekrar deneyin.");
  }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = "kiler-etiketler.pdf";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Bildirim düğmeleri gibi bağlantı olmayan yerlerden etiket açar. */
export function openLabels(ids?: string[]) {
  if (isStandalone()) {
    downloadLabels(ids).catch((e: unknown) => toast.error(e instanceof Error ? e.message : "Etiketler hazırlanamadı."));
  } else {
    window.open(labelsUrl(ids), "_blank", "noopener");
  }
}

/** Etiket PDF'ini yeni sekmede açan bağlantı (ana ekran uygulamasında indirir). */
export function PrintLabelsLink({
  ids,
  children,
  className,
  variant = "outline",
  disabled,
}: {
  ids?: string[];
  children?: ReactNode;
  className?: string;
  variant?: "default" | "outline" | "secondary" | "ghost";
  disabled?: boolean;
}) {
  const [pending, setPending] = useState(false);
  return (
    <a
      href={labelsUrl(ids)}
      target="_blank"
      rel="noopener"
      aria-disabled={disabled || pending || undefined}
      className={cn(
        buttonVariants({ variant }),
        "h-12 gap-2 px-4",
        (disabled || pending) && "pointer-events-none opacity-50",
        className,
      )}
      onClick={(e) => {
        if (disabled) {
          e.preventDefault();
          return;
        }
        if (!isStandalone()) return;
        e.preventDefault();
        setPending(true);
        downloadLabels(ids)
          .catch((err: unknown) => toast.error(err instanceof Error ? err.message : "Etiketler hazırlanamadı."))
          .finally(() => setPending(false));
      }}
    >
      <Printer aria-hidden />
      {pending ? "Hazırlanıyor…" : (children ?? "Etiket yazdır")}
    </a>
  );
}
