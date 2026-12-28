"use client";

import { X } from "lucide-react";
import { dismissSetupAction } from "@/app/(app)/pano/actions";
import { useAction } from "@/components/app/use-action";

/** "İlk adımlar" kartını kapatır; bildirimdeki "Geri al" kartı geri getirir. */
export function DismissSetupButton() {
  const { pending, run } = useAction();
  return (
    <button
      type="button"
      aria-label="İlk adımları kapat"
      disabled={pending}
      onClick={() =>
        run(() => dismissSetupAction(), {
          success: "İlk adımlar kapatıldı.",
          undo: { action: () => dismissSetupAction(true), success: "İlk adımlar geri geldi." },
        })
      }
      // Çarpı başlık satırıyla ortalı, ucu kartın sağ iç kenarında
      className="-mt-2.5 -mr-4 flex size-11 shrink-0 items-center justify-center rounded-xl text-muted-foreground hover:bg-background/60 disabled:opacity-50"
      data-testid="setup-dismiss"
    >
      <X className="size-5" aria-hidden />
    </button>
  );
}
