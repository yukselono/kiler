"use client"

import { useTheme } from "next-themes"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from "lucide-react"

/**
 * Bildirim düğmeleri görünüşte küçük kalır; dokunma alanı görünmez katmanla ~44px'e çıkar. Sonner kendi
 * stilinde odak çerçevesini kapattığı için (katmansız CSS katmanlı yardımcıları ezer) odak çerçevesi `!` ile zorlanır.
 */
const hitArea =
  "after:absolute after:-inset-3 focus-visible:outline-2! focus-visible:outline-offset-2! focus-visible:outline-ring!"

const Toaster = ({ toastOptions, ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()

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
