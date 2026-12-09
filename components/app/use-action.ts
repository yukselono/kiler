"use client";

import { unstable_rethrow } from "next/navigation";
import { useCallback, useTransition } from "react";
import { toast } from "sonner";
import {
  type ActionOutcome,
  resolveSuccessMessage,
  settleActionResult,
  thrownActionMessage,
} from "@/lib/actions/outcome";

/** Geri alma süresi: bildirim bu kadar açık kalır. */
const UNDO_TOAST_MS = 8000;

export interface UndoOptions {
  /** Değişikliği geri alan sunucu işlemi */
  action: () => Promise<ActionOutcome<unknown>>;
  /** Geri alındıktan sonraki bildirim (varsayılan: "Geri alındı.") */
  success?: string;
  /** Geri alındıktan sonra (ör. sayfaya geri dönmek için) */
  onUndone?: () => void;
}

export interface RunOptions<T> {
  /** Başarı bildirimi (null: gösterme) */
  success?: string | null | ((data: T) => string | null);
  onSuccess?: (data: T) => void;
  onError?: (message: string) => void;
  /** false: hata bildirimi gösterilmez (hata formda `onError` ile gösteriliyorsa) */
  errorToast?: boolean;
  /**
   * Başarı bildirimine "Geri al" düğmesi ekler (yalnızca başarı iletisi varsa). İşlemin döndürdüğü veriye
   * göre (ör. silinen kaydın kopyası) kurulacaksa işlev olarak verilir.
   */
  undo?: UndoOptions | ((data: T) => UndoOptions | undefined);
}

/**
 * Sunucu işlemi `redirect()` çağırdıysa Next.js istemcideki sözü bir yönlendirme "hatası"yla reddeder (bu sürümde
 * yönlendirmeyi RedirectBoundary yapar). Bu bir hata değildir: ayırt etmek için.
 */
function isNavigationSignal(err: unknown): boolean {
  try {
    unstable_rethrow(err);
    return false;
  } catch {
    return true;
  }
}

/** Bildirimdeki "Geri al" düğmesinin çalıştırdığı işlem; hata olursa bildirir. */
async function runUndo(undo: UndoOptions) {
  let ok = false;
  try {
    const settled = settleActionResult(await undo.action());
    if (settled.kind === "error") toast.error(settled.message);
    else ok = true;
  } catch (err) {
    if (isNavigationSignal(err)) ok = true;
    else toast.error(thrownActionMessage(err, navigator.onLine));
  }
  if (!ok) return;
  toast.success(undo.success ?? "Geri alındı.");
  undo.onUndone?.();
}

/** Başarı bildirimi: geri alınabilirse "Geri al" düğmesiyle ve daha uzun süre gösterilir. */
export function successToast(message: string, undo?: UndoOptions) {
  if (!undo) {
    toast.success(message);
    return;
  }
  toast.success(message, {
    duration: UNDO_TOAST_MS,
    action: { label: "Geri al", onClick: () => void runUndo(undo) },
  });
}

/**
 * Sunucu işlemlerini istemciden çalıştırmanın ortak yolu: bekleme durumu (`pending`), hata/uyarı/başarı
 * bildirimleri ve isteğe bağlı "Geri al". Ağ hatası ya da eski sürüm yüzünden fırlatan işlem de Türkçe
 * bir hata bildirimine dönüşür; `pending` her durumda sıfırlanır, arayüz takılı kalmaz.
 *
 * `run` sonucu bekletilebilir: başarıda (ya da sunucu yönlendirdiyse) `true`, hatada `false` döner.
 * İşlem `{ warning }` döndürürse (ör. kayıt yapıldı ama hedefler hesaplanamadı) uyarı gösterilir.
 */
export function useAction() {
  const [pending, startTransition] = useTransition();

  const run = useCallback(
    <T>(action: () => Promise<ActionOutcome<T>>, opts: RunOptions<T> = {}): Promise<boolean> =>
      new Promise<boolean>((resolve) => {
        startTransition(async () => {
          let res: ActionOutcome<T>;
          try {
            res = await action();
          } catch (err) {
            if (isNavigationSignal(err)) {
              // Sunucu yönlendirdi: başarı sayılır; sinyal yönlendirmeyi yapacak sınıra iletilir.
              resolve(true);
              throw err;
            }
            const msg = thrownActionMessage(err, navigator.onLine);
            if (opts.errorToast !== false) toast.error(msg);
            opts.onError?.(msg);
            resolve(false);
            return;
          }
          const settled = settleActionResult(res);
          if (settled.kind === "redirected") {
            resolve(true); // eski sürümlerde yönlendirme sözü boş sonuçla çözerdi
            return;
          }
          if (settled.kind === "error") {
            if (opts.errorToast !== false) toast.error(settled.message);
            opts.onError?.(settled.message);
            resolve(false);
            return;
          }
          if (settled.warning) {
            toast.warning(settled.warning);
          } else {
            const msg = resolveSuccessMessage(opts.success, settled.data);
            if (msg) successToast(msg, typeof opts.undo === "function" ? opts.undo(settled.data) : opts.undo);
          }
          resolve(true);
          opts.onSuccess?.(settled.data);
        });
      }),
    [],
  );

  return { pending, run };
}
