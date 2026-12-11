"use client";

import { undoSettledAction } from "@/app/(app)/liste/actions";
import { type SettledListItem, settledMessage } from "@/lib/list-settle";
import { successToast } from "./use-action";

/** Stoğa eklenen ürün alışveriş listesinde bir satırı işaretlediyse (ya da azalttıysa) bildirir; "Geri al" ile eski haline döner. */
export function showSettledToast(items: readonly SettledListItem[]) {
  if (!items.length) return;
  successToast(settledMessage(items), {
    action: () => undoSettledAction(items.map((i) => ({ id: i.id, ...i.before }))),
    success: "Liste eski haline döndü.",
  });
}
