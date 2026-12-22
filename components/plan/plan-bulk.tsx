"use client";

import { ListPlus, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { addTargetAction, addToListAction } from "@/app/(app)/plan/actions";
import { Field, NativeSelect, TextInput } from "@/components/app/form";
import { parseDecimal } from "@/components/app/household-editors";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import type { ListAddInput } from "@/lib/services/list";

export function AddGapsButton({
  items,
  label,
  variant,
}: {
  items: ListAddInput[];
  label: string;
  variant?: "default" | "outline";
}) {
  const { pending, run } = useAction();
  if (!items.length) return null;
  return (
    <Button
      variant={variant}
      className="h-12 w-full text-base"
      disabled={pending}
      data-testid="add-gaps"
      onClick={() =>
        void run(() => addToListAction(items), {
          success: ({ added, updated }) =>
            added || updated
              ? `Alışveriş listesine ${added} kalem eklendi${updated ? `, ${updated} kalem güncellendi` : ""}.`
              : "Hepsi zaten listede.",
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
  const { pending, run } = useAction();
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
                void run(() => addTargetAction(planId, item.id, n, item.unit), {
                  success: "Plana eklendi.",
                  onSuccess: () => {
                    setOpen(false);
                    setItemId("");
                  },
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
