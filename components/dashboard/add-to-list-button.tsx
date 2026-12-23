"use client";

import { addToListAction } from "@/app/(app)/plan/actions";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";

/** Tüketilecek ürünün yenisini alışveriş listesine ekler. */
export function AddToListButton({ title, item }: { title: string; item: { catalogItemId: string; quantity: number; unit: string } }) {
  const { pending, run } = useAction();
  return (
    <Button
      variant="secondary"
      className="h-12 shrink-0 rounded-lg px-4 text-base"
      disabled={pending}
      aria-label={`Yenisini listeye ekle: ${title}`}
      onClick={() => void run(() => addToListAction([item]), { success: ({ added, updated }) => (added || updated ? "Alışveriş listesine eklendi." : "Zaten listede.") })}
    >
      Listeye ekle
    </Button>
  );
}
