"use client";

import { Archive, Ban, Check, Gift, MapPin, PackageOpen, ShoppingBag, Utensils } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { completeCheckAction, consumeLotAction, updateLotAction } from "@/app/(app)/envanter/actions";
import { NativeSelect, TextInput } from "@/components/app/form";
import { parseDecimal } from "@/components/app/household-editors";
import { type UndoOptions, useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import type { ActionResult } from "@/lib/actions/result";

export function LotActions({
  lotId,
  version,
  status,
  quantity,
  unit,
  locationId,
  locations,
}: {
  lotId: string;
  version: number;
  status: string;
  quantity: number;
  unit: string;
  locationId: string | null;
  locations: { id: string; name: string }[];
}) {
  const router = useRouter();
  const { pending, run: runAction } = useAction();
  const [drawer, setDrawer] = useState<null | "partial" | "move">(null);
  const [amount, setAmount] = useState("1");
  const [target, setTarget] = useState(locationId ?? "");
  const inactive = ["consumed", "discarded", "donated"].includes(status);

  function run(fn: () => Promise<ActionResult<unknown>>, ok: string, opts: { back?: boolean; undo?: UndoOptions } = {}) {
    void runAction(fn, {
      success: ok,
      undo: opts.undo,
      onSuccess: () => {
        setDrawer(null);
        if (opts.back) router.push("/envanter");
      },
    });
  }

  /**
   * Tüketildi / atıldı / bağışlandı geri alınabilir: lot önceki durumuna döner (sürüm denetimi olmadan; bu
   * arada başkası değiştirdiyse son yazan kazanır). Sunucu işlemi açık sayfayı yeniler; lot listede yeniden görünür.
   */
  const undoStatus = (): UndoOptions => ({
    action: () => updateLotAction(lotId, { status: status as "active" | "opened" | "in_bag" }),
    success: "Geri alındı; lot yeniden stokta.",
  });
  const undoAmount = (): UndoOptions => ({
    action: () => updateLotAction(lotId, { quantity }),
    success: "Geri alındı; miktar eski haline döndü.",
  });

  if (inactive) {
    return (
      <Button
        variant="outline"
        className="h-12 w-full"
        disabled={pending}
        onClick={() => run(() => updateLotAction(lotId, { status: "active" }, version), "Lot yeniden stokta.")}
      >
        <Archive /> Yeniden stoğa al
      </Button>
    );
  }

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <Button className="h-12" disabled={pending} onClick={() => run(() => consumeLotAction(lotId), "Tüketildi olarak işaretlendi.", { back: true, undo: undoStatus() })} data-testid="lot-consume">
          <Utensils /> Tüketildi
        </Button>
        <Button variant="outline" className="h-12" disabled={pending || quantity <= 1} onClick={() => setDrawer("partial")}>
          Bir kısmı tüketildi
        </Button>
        <Button variant="outline" className="h-12" disabled={pending} onClick={() => setDrawer("move")}>
          <MapPin /> Taşı
        </Button>
        {status === "opened" ? (
          <Button variant="outline" className="h-12" disabled={pending} onClick={() => run(() => updateLotAction(lotId, { status: "active", openedOn: null }, version), "Kapalı olarak işaretlendi.")}>
            <Check /> Açılmadı
          </Button>
        ) : (
          <Button variant="outline" className="h-12" disabled={pending} onClick={() => run(() => updateLotAction(lotId, { status: "opened" }, version), "Açıldı olarak işaretlendi.")}>
            <PackageOpen /> Açıldı
          </Button>
        )}
        {status === "in_bag" ? (
          <Button variant="outline" className="h-12" disabled={pending} onClick={() => run(() => updateLotAction(lotId, { status: "active" }, version), "Ev stoğuna alındı.")}>
            <ShoppingBag /> Çantadan çıkar
          </Button>
        ) : (
          <Button variant="outline" className="h-12" disabled={pending} onClick={() => run(() => updateLotAction(lotId, { status: "in_bag" }, version), "Acil çantaya ayrıldı.")}>
            <ShoppingBag /> Çantaya ayır
          </Button>
        )}
        <Button variant="outline" className="h-12" disabled={pending} onClick={() => run(() => consumeLotAction(lotId, { status: "donated" }), "Bağışlandı olarak işaretlendi.", { back: true, undo: undoStatus() })}>
          <Gift /> Bağışlandı
        </Button>
        <Button variant="destructive" className="h-12" disabled={pending} onClick={() => run(() => consumeLotAction(lotId, { status: "discarded" }), "Atıldı olarak işaretlendi.", { back: true, undo: undoStatus() })}>
          <Ban /> Atıldı
        </Button>
      </div>

      <Drawer open={drawer !== null} onOpenChange={(o) => !o && setDrawer(null)}>
        <DrawerContent>
          {drawer === "partial" ? (
            <>
              <DrawerHeader>
                <DrawerTitle>Ne kadarı tüketildi?</DrawerTitle>
                <DrawerDescription>
                  Stokta {String(quantity).replace(".", ",")} {unit} var.
                </DrawerDescription>
              </DrawerHeader>
              <div className="px-4">
                <TextInput aria-label="Tüketilen miktar" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </div>
              <DrawerFooter>
                <Button
                  className="h-12"
                  disabled={pending}
                  onClick={() => {
                    const n = parseDecimal(amount);
                    if (!n || n <= 0) return toast.error("Geçerli bir miktar girin.");
                    run(() => consumeLotAction(lotId, { amount: n }), "Stok güncellendi.", { undo: n < quantity ? undoAmount() : undoStatus() });
                  }}
                >
                  Kaydet
                </Button>
              </DrawerFooter>
            </>
          ) : drawer === "move" ? (
            <>
              <DrawerHeader>
                <DrawerTitle>Nereye taşındı?</DrawerTitle>
              </DrawerHeader>
              <div className="px-4">
                <NativeSelect aria-label="Yeni konum" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="Konum yok" options={locations.map((l) => ({ value: l.id, label: l.name }))} />
              </div>
              <DrawerFooter>
                <Button className="h-12" disabled={pending} onClick={() => run(() => updateLotAction(lotId, { locationId: target || null }, version), "Taşındı.")}>
                  Taşı
                </Button>
              </DrawerFooter>
            </>
          ) : null}
        </DrawerContent>
      </Drawer>
    </div>
  );
}

export const checkDoneMessage = (next: string | null) => (next ? `Yapıldı. Sonraki kontrol: ${next}` : "Yapıldı.");

export function CheckDoneButton({ checkId, label = "Yapıldı", subject }: { checkId: string; label?: string; subject?: string }) {
  const { pending, run } = useAction();
  return (
    <Button
      variant="secondary"
      className="h-12 rounded-lg px-4 text-base"
      aria-label={subject ? `${label}: ${subject}` : undefined}
      disabled={pending}
      onClick={() => void run(() => completeCheckAction(checkId), { success: checkDoneMessage })}
    >
      {label}
    </Button>
  );
}
