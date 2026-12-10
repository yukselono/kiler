"use client";

/**
 * Kalem tercihleri çekmecesi (SPEC §5.3, §6.2): tercih edilen ürün (paket yuvarlaması + etiket kalorisi),
 * tercih edilen mağaza, öncelik ve kontrol sıklığı. Plan satırındaki "Tercihler" düğmesiyle açılır.
 */
import { Settings2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { saveCatalogPrefAction } from "@/app/(app)/plan/pref-actions";
import { ChoiceChips, Field, NativeSelect, TextInput } from "@/components/app/form";
import { StoreInput } from "@/components/app/store-input";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import type { Priority } from "@/lib/engine/types";
import { formatNumber, priorityLabel, priorityOrder } from "@/lib/i18n/tr";

export interface PrefProductOption {
  id: string;
  label: string;
  packSize: number | null;
  packUnit: string | null;
  kcalPerPack: number | null;
}

export interface PrefDrawerData {
  catalogItemId: string;
  itemName: string;
  unit: string;
  /** Kayıtlı tercihler (null: katalog varsayılanı) */
  preferredProductId: string | null;
  preferredSource: string | null;
  priority: Priority | null;
  checkIntervalDays: number | null;
  /** Katalog varsayılanları (gösterim için) */
  defaults: { source: string | null; priority: Priority; checkIntervalDays: number | null; pack: string | null };
  products: PrefProductOption[];
}

const DEFAULT = "";

export function productPackText(p: Pick<PrefProductOption, "packSize" | "packUnit" | "kcalPerPack">): string {
  const parts: string[] = [];
  if (p.packSize && p.packUnit) parts.push(`${formatNumber(p.packSize, 2)} ${p.packUnit}`);
  if (p.kcalPerPack) parts.push(`${formatNumber(p.kcalPerPack, 0)} kcal`);
  return parts.join(" · ");
}

export function PrefButton({ data }: { data: PrefDrawerData }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" className="h-11 px-2" onClick={() => setOpen(true)} data-testid="pref-open">
        <Settings2 /> Tercihler
      </Button>
      {open ? <PrefDrawer data={data} open={open} onOpenChange={setOpen} /> : null}
    </>
  );
}

function PrefDrawer({ data, open, onOpenChange }: { data: PrefDrawerData; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [productId, setProductId] = useState(data.preferredProductId ?? DEFAULT);
  const [store, setStore] = useState(data.preferredSource ?? DEFAULT);
  const [priority, setPriority] = useState<Priority | typeof DEFAULT>(data.priority ?? DEFAULT);
  const [intervalText, setIntervalText] = useState(data.checkIntervalDays ? String(data.checkIntervalDays) : "");
  const { pending, run } = useAction();
  const ids = { product: `pref-product-${data.catalogItemId}`, store: `pref-store-${data.catalogItemId}`, interval: `pref-interval-${data.catalogItemId}` };

  const selected = data.products.find((p) => p.id === productId);
  const intervalValue = intervalText.trim() ? Number(intervalText.trim()) : null;
  const intervalError =
    intervalValue !== null && (!Number.isInteger(intervalValue) || intervalValue < 1 || intervalValue > 3650)
      ? "1 ile 3650 arasında tam gün girin."
      : null;

  const priorityOptions = [
    { value: DEFAULT as Priority | typeof DEFAULT, label: `Katalog (${priorityLabel[data.defaults.priority]})` },
    ...priorityOrder.map((p) => ({ value: p as Priority | typeof DEFAULT, label: priorityLabel[p] })),
  ];

  function save() {
    if (intervalError) return;
    // `{ warning }` dönerse (kaydedildi ama öneriler hesaplanamadı) ortak yardımcı uyarı gösterir.
    void run(
      () =>
        saveCatalogPrefAction({
          catalogItemId: data.catalogItemId,
          preferredProductId: productId || null,
          preferredSource: store.trim() || null,
          priority: priority || null,
          checkIntervalDays: intervalValue,
        }),
      {
        success: (d) =>
          d.checksUpdated
            ? `Tercihler kaydedildi; ${d.checksUpdated} kontrol görevinin tarihi güncellendi.`
            : "Tercihler kaydedildi; öneriler yeniden hesaplandı.",
        onSuccess: () => onOpenChange(false),
      },
    );
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="max-h-[92dvh]">
        <DrawerHeader>
          <DrawerTitle>Tercihler: {data.itemName}</DrawerTitle>
          <DrawerDescription>Boş bırakılan alanlarda katalog varsayılanı kullanılır.</DrawerDescription>
        </DrawerHeader>
        <form
          noValidate
          className="space-y-5 overflow-y-auto px-4 pb-2"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <fieldset disabled={pending} className="min-w-0 space-y-5">
            <Field
              label="Tercih edilen ürün"
              htmlFor={ids.product}
              hint={
                data.products.length
                  ? selected
                    ? `Hedef bu ürünün paketine yuvarlanır${selected.kcalPerPack ? "; kalori hesabında etiketteki paket kalorisi kullanılır" : ""}.`
                    : `Ürün seçilmezse katalog paketi kullanılır${data.defaults.pack ? ` (${data.defaults.pack})` : ""}.`
                  : undefined
              }
            >
              {data.products.length ? (
                <NativeSelect
                  id={ids.product}
                  value={productId}
                  onChange={(e) => setProductId(e.target.value)}
                  placeholder={`Seçilmedi (katalog paketi${data.defaults.pack ? `: ${data.defaults.pack}` : ""})`}
                  options={data.products.map((p) => {
                    const pack = productPackText(p);
                    return { value: p.id, label: pack ? `${p.label} (${pack})` : p.label };
                  })}
                />
              ) : (
                <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
                  Bu kaleme bağlı ürün yok. Ürünü{" "}
                  <Link href="/envanter/yeni" className="font-medium text-primary underline underline-offset-4">
                    stok eklerken
                  </Link>{" "}
                  ya da tur modunda barkodla tanımlayın; sonra buradan seçebilirsiniz.
                </p>
              )}
            </Field>

            <Field
              label="Nereden alınır?"
              htmlFor={ids.store}
              hint="Alışveriş listesine eklenen satırlar bu adın altında toplanır. Listeden seçin ya da kendiniz yazın; boş bırakılırsa katalogdaki kullanılır."
            >
              <StoreInput
                id={ids.store}
                value={store}
                onChange={(e) => setStore(e.target.value)}
                placeholder={`Katalog (${data.defaults.source ?? "Diğer"})`}
                suggestions={data.preferredSource ? [data.preferredSource] : []}
              />
            </Field>

            <div className="space-y-1.5">
              <p className="text-sm font-medium">Öncelik</p>
              <ChoiceChips
                ariaLabel="Öncelik"
                options={priorityOptions}
                value={priority}
                onChange={(v) => setPriority(v as Priority | typeof DEFAULT)}
              />
            </div>

            <Field
              label="Kontrol sıklığı (gün)"
              htmlFor={ids.interval}
              error={intervalError}
              hint={`Boşsa katalog: ${data.defaults.checkIntervalDays ? `${data.defaults.checkIntervalDays} gün` : "kontrol yok"}. Var olan kontrol görevlerinin tarihi de güncellenir.`}
            >
              <TextInput
                id={ids.interval}
                inputMode="numeric"
                value={intervalText}
                placeholder={data.defaults.checkIntervalDays ? String(data.defaults.checkIntervalDays) : "—"}
                aria-invalid={!!intervalError}
                onChange={(e) => setIntervalText(e.target.value.replace(/[^\d]/g, ""))}
              />
            </Field>
          </fieldset>
          <button type="submit" hidden aria-hidden tabIndex={-1} />
        </form>
        <DrawerFooter>
          <Button className="h-12" disabled={pending || !!intervalError} onClick={save}>
            {pending ? "Kaydediliyor…" : "Kaydet"}
          </Button>
          <Button variant="outline" className="h-12" disabled={pending} onClick={() => onOpenChange(false)}>
            Vazgeç
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
