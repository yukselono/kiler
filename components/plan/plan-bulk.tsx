"use client";

import { ListPlus, Plus } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { addTargetAction, addToListAction } from "@/app/(app)/plan/actions";
import { Field, NativeSelect, TextInput } from "@/components/app/form";
import { parseDecimal } from "@/components/app/household-editors";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import type { ListAddInput } from "@/lib/services/list";

export function AddGapsButton({ items, label }: { items: ListAddInput[]; label: string }) {
  const [pending, startTransition] = useTransition();
  if (!items.length) return null;
  return (
    <Button
      className="h-12 w-full"
      disabled={pending}
      data-testid="add-gaps"
      onClick={() =>
        startTransition(async () => {
          const res = await addToListAction(items);
          if (!res.ok) { toast.error(res.error); return; }
          const { added, updated } = res.data;
          toast.success(
            added || updated
              ? `Alışveriş listesine ${added} kalem eklendi${updated ? `, ${updated} kalem güncellendi` : ""}.`
              : "Hepsi zaten listede.",
          );
        })
      }
    >
      <ListPlus /> {pending ? "Ekleniyor…" : label}
    </Button>
  );
}

export function AddTargetButton({
  planId,
  options,
}: {
  planId: string;
  options: { id: string; name: string; category: string; unit: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [itemId, setItemId] = useState("");
  const [qty, setQty] = useState("1");
  const [pending, startTransition] = useTransition();
  const item = options.find((o) => o.id === itemId);
  return (
    <>
      <Button variant="ghost" className="h-11" onClick={() => setOpen(true)}>
        <Plus /> Kalem ekle
      </Button>
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>Plana kalem ekle</DrawerTitle>
            <DrawerDescription>Motorun önermediği bir kalemi elle hedef olarak ekleyin.</DrawerDescription>
          </DrawerHeader>
          <div className="space-y-3 px-4">
            <Field label="Kalem" htmlFor="add-target-item">
              <NativeSelect
                id="add-target-item"
                value={itemId}
                onChange={(e) => setItemId(e.target.value)}
                placeholder="Seçin…"
                options={options.map((o) => ({ value: o.id, label: `${o.name} (${o.category})` }))}
              />
            </Field>
            <Field label={`Hedef${item ? ` (${item.unit})` : ""}`} htmlFor="add-target-qty">
              <TextInput id="add-target-qty" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />
            </Field>
          </div>
          <DrawerFooter>
            <Button
              className="h-12"
              disabled={pending || !item}
              onClick={() => {
                const n = parseDecimal(qty);
                if (!item || !n || n <= 0) return toast.error("Kalem ve miktar seçin.");
                startTransition(async () => {
                  const res = await addTargetAction(planId, item.id, n, item.unit);
                  if (!res.ok) { toast.error(res.error); return; }
                  toast.success("Plana eklendi.");
                  setOpen(false);
                  setItemId("");
                });
              }}
            >
              Ekle
            </Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    </>
  );
}
