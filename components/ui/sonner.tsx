"use client"

import { useEffect, useRef } from "react"
import { useTheme } from "next-themes"
import { toast, Toaster as Sonner, type ToasterProps, useSonner } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from "lucide-react"

/**
 * Bildirim düğmeleri görünüşte küçük kalır; dokunma alanı görünmez katmanla ~44px'e çıkar. Sonner kendi
 * stilinde odak çerçevesini kapattığı için (katmansız CSS katmanlı yardımcıları ezer) odak çerçevesi `!` ile zorlanır.
 */
const hitArea =
  "after:absolute after:-inset-3 focus-visible:outline-2! focus-visible:outline-offset-2! focus-visible:outline-ring!"

const DEFAULT_MS = 4000
/** Fare ya da parmak bildirimin üstünde kalınca Sonner süreyi durdurur; en çok bu kat kadar beklenir */
const MAX_HOLD = 1.5

/**
 * Bilgi ve başarı bildirimleri ekranda takılı kalmasın: dokunmatikte "üzerinden ayrıldı" olayı gelmediği için Sonner'ın
 * durdurduğu süre hiç devam etmeyebiliyor ve bildirim alttaki düğmeyi örtüyordu. Hata ve uyarılar okunana kadar durabilir.
 */
function useToastLimit() {
  const { toasts } = useSonner()
  const seen = useRef(new Map<string | number, number>())
  useEffect(() => {
    const live = new Set(toasts.map((t) => t.id))
    for (const [id, timer] of seen.current) {
      if (live.has(id)) continue
      window.clearTimeout(timer)
      seen.current.delete(id)
    }
    for (const t of toasts) {
      const ms = t.duration ?? DEFAULT_MS
      if (seen.current.has(t.id) || t.type === "error" || t.type === "warning" || t.type === "loading" || !Number.isFinite(ms)) continue
      seen.current.set(t.id, window.setTimeout(() => toast.dismiss(t.id), ms * MAX_HOLD))
    }
  }, [toasts])
}

const Toaster = ({ toastOptions, ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()
  useToastLimit()

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      icons={{
        success: (
          <CircleCheckIcon className="size-4" />
        ),
        info: (
          <InfoIcon className="size-4" />
        ),
        warning: (
          <TriangleAlertIcon className="size-4" />
        ),
        error: (
          <OctagonXIcon className="size-4" />
        ),
        loading: (
          <Loader2Icon className="size-4 animate-spin" />
        ),
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      // Türkçe ekran okuyucu etiketleri (varsayılanları İngilizce: "Notifications", "Close toast").
      containerAriaLabel="Bildirimler"
      toastOptions={{
        closeButtonAriaLabel: "Bildirimi kapat",
        ...toastOptions,
        classNames: {
          toast: "cn-toast",
          closeButton: hitArea,
          actionButton: `relative ${hitArea}`,
          cancelButton: `relative ${hitArea}`,
          ...toastOptions?.classNames,
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
