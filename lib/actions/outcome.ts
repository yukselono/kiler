/**
 * İstemciden çağrılan sunucu işlemlerinin sonucunu yorumlayan saf yardımcılar (components/app/use-action.ts).
 * Sunucu işlemi ya `ActionResult` döndürür, ya yönlendirir (undefined) ya da ağ/sürüm sorunu yüzünden fırlatır.
 */
import type { ActionResult } from "./result";

export const OFFLINE_MESSAGE = "İnternet bağlantısı yok. Bağlantı gelince tekrar deneyin.";
export const UNREACHABLE_MESSAGE = "Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.";
export const STALE_CLIENT_MESSAGE = "Kiler güncellendi. Sayfayı yenileyip tekrar deneyin.";
export const GENERIC_ERROR_MESSAGE = "İşlem tamamlanamadı. Tekrar deneyin.";

/** Sunucu işleminin döndürebileceği her şey: sonuç ya da (yönlendirmede) hiçbir şey. */
export type ActionOutcome<T> = ActionResult<T> | undefined | void;

export type SettledAction<T> =
  | { kind: "redirected" }
  | { kind: "error"; message: string }
  | { kind: "ok"; data: T; warning: string | null };

/** Sonucu üç duruma indirger; `{ warning }` taşıyan veri (kaydedildi ama…) uyarı olarak ayrılır. */
export function settleActionResult<T>(res: ActionOutcome<T>): SettledAction<T> {
  if (!res) return { kind: "redirected" };
  if (!res.ok) return { kind: "error", message: res.error?.trim() || GENERIC_ERROR_MESSAGE };
  const warning = (res.data as { warning?: unknown } | null | undefined)?.warning;
  return { kind: "ok", data: res.data, warning: typeof warning === "string" && warning ? warning : null };
}

/**
 * Sunucu işlemi fırlattığında gösterilecek ileti. Ağ hatası, çevrimdışılık ve yeni dağıtımdan sonra eski
 * sayfanın artık var olmayan bir işlemi çağırması (sayfayı yenilemek çözer) ayrı ayrı anlatılır.
 */
export function thrownActionMessage(err: unknown, online: boolean): string {
  if (!online) return OFFLINE_MESSAGE;
  const message = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  if (/server action/i.test(message) && /(not found|failed to find|older or newer deployment)/i.test(message)) {
    return STALE_CLIENT_MESSAGE;
  }
  return UNREACHABLE_MESSAGE;
}

/** Başarı iletisi seçeneğini çözer (sabit metin, veriye bağlı metin ya da hiç). */
export function resolveSuccessMessage<T>(opt: string | null | undefined | ((data: T) => string | null), data: T): string | null {
  return typeof opt === "function" ? opt(data) : (opt ?? null);
}
