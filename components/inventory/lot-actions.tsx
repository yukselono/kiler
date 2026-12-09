"use client";

import { Archive, Ban, Check, Gift, MapPin, PackageOpen, ShoppingBag, Utensils } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { completeCheckAction, consumeLotAction, updateLotAction } from "@/app/(app)/envanter/actions";
import { NativeSelect, TextInput } from "@/components/app/form";
import { parseDecimal } from "@/components/app/household-editors";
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
  const [pending, startTransition] = useTransition();
  const [drawer, setDrawer] = useState<null | "partial" | "move">(null);
  const [amount, setAmount] = useState("1");
  const [target, setTarget] = useState(locationId ?? "");
  const inactive = ["consumed", "discarded", "donated"].includes(status);

  function run(fn: () => Promise<ActionResult<unknown>>, ok: string, back = false) {
    startTransition(async () => {
      const res = await fn();
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(ok);
      setDrawer(null);
      if (back) router.push("/envanter");
    });
  }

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
        <Button className="h-12" disabled={pending} onClick={() => run(() => consumeLotAction(lotId), "Tüketildi olarak işaretlendi.", true)} data-testid="lot-consume">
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
        <Button variant="outline" className="h-12" disabled={pending} onClick={() => run(() => consumeLotAction(lotId, { status: "donated" }), "Bağışlandı olarak işaretlendi.", true)}>
          <Gift /> Bağışlandı
        </Button>
        <Button variant="destructive" className="h-12" disabled={pending} onClick={() => run(() => consumeLotAction(lotId, { status: "discarded" }), "Atıldı olarak işaretlendi.", true)}>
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
                    run(() => consumeLotAction(lotId, { amount: n }), "Stok güncellendi.");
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

export function CheckDoneButton({ checkId }: { checkId: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      className="h-11"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const res = await completeCheckAction(checkId);
          if (res.ok) toast.success(res.data ? `Yapıldı. Sonraki kontrol: ${res.data}` : "Yapıldı.");
          else toast.error(res.error);
        })
      }
    >
      <Check /> Yapıldı
    </Button>
  );
}
