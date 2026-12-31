"use client";

import { X } from "lucide-react";
import { useSyncExternalStore } from "react";
import { SWIPE_LEARNED_KEY as KEY } from "@/lib/swipe-hint";

const listeners = new Set<() => void>();

function learned(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return true;
  }
}

export function markSwipeLearned() {
  if (learned()) return;
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    /* depolama kapalı: ipucu zaten gösterilmiyor */
  }
  for (const l of listeners) l();
}

/** Dokunmatik ekranda tek satırlık ipucu. Sunucuda da çizilir ki sonradan belirip sayfayı kaydırmasın (lib/swipe-hint.ts). */
export function SwipeHint({ right, left }: { right: string; left: string }) {
  const hidden = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    learned,
    () => false,
  );
  if (hidden) return null;
  return (
    <div className="hidden items-center justify-between gap-2 rounded-xl bg-muted py-1 pr-1 pl-4 text-sm pointer-coarse:flex in-data-swipe-learned:hidden!" data-testid="swipe-hint">
      <p>
        Sağa kaydırın: <span className="font-medium">{right}</span>. Sola: <span className="font-medium">{left}</span>.
      </p>
      <button type="button" aria-label="İpucunu kapat" onClick={markSwipeLearned} className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground">
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}
