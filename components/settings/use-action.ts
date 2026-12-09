"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/actions/result";

export interface RunOptions<T> {
  /** Başarı bildirimi (null: gösterme) */
  success?: string | null | ((data: T) => string | null);
  onSuccess?: (data: T) => void;
  onError?: (message: string) => void;
}

/**
 * Sunucu işlemi çalıştırır: bekleme durumu, hata ve uyarı bildirimleri.
 * İşlem `{ warning }` döndürürse (ör. kayıt yapıldı ama hedefler hesaplanamadı) uyarı gösterilir.
 */
export function useAction() {
  const [pending, startTransition] = useTransition();

  function run<T>(action: () => Promise<ActionResult<T> | undefined>, opts: RunOptions<T> = {}) {
    startTransition(async () => {
      let res: ActionResult<T> | undefined;
      try {
        res = await action();
      } catch {
        const msg = "Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.";
        toast.error(msg);
        opts.onError?.(msg);
        return;
      }
      if (!res) return; // sunucu yönlendirdi
      if (!res.ok) {
        toast.error(res.error);
        opts.onError?.(res.error);
        return;
      }
      const warning = (res.data as { warning?: unknown } | undefined)?.warning;
      if (typeof warning === "string" && warning) {
        toast.warning(warning);
      } else {
        const msg = typeof opts.success === "function" ? opts.success(res.data) : opts.success;
        if (msg) toast.success(msg);
      }
      opts.onSuccess?.(res.data);
    });
  }

  return { pending, run };
}
