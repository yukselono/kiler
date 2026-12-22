"use client";

import { Search, SlidersHorizontal, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Field, NativeSelect, TextInput } from "@/components/app/form";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { CATEGORIES, priorityLabel, priorityOrder } from "@/lib/i18n/tr";
import { dateStatusLabel } from "@/lib/inventory/status";

const KEYS = ["kategori", "konum", "tarih", "oncelik", "hepsi"] as const;
type Key = (typeof KEYS)[number];
type Draft = Partial<Record<Key | "gorunum", string>>;

const DATE_OPTIONS = (["expired", "soon", "none", "ok"] as const).map((s) => ({ value: s as string, label: dateStatusLabel[s] }));
const PRIORITY_OPTIONS = priorityOrder.map((p) => ({ value: p as string, label: priorityLabel[p] }));

/** Arama kutusu ve tek "Filtrele" düğmesi. Seçenekler çekmecede; açık olanlar arama kutusunun altında, dokununca kalkar. */
export function InventoryFilters({ locations }: { locations: { id: string; name: string }[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(sp.get("q") ?? "");
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>({});
  const locationOptions = [...locations.map((l) => ({ value: l.id, label: l.name })), { value: "none", label: "Konumu olmayanlar" }];

  function update(patch: Record<string, string | null | undefined>) {
    const next = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    const query = next.toString();
    startTransition(() => router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false }));
  }

  useEffect(() => {
    const t = setTimeout(() => {
      if ((sp.get("q") ?? "") !== q) update({ q: q || null });
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const labelOf: Record<Key, (v: string) => string> = {
    kategori: (v) => v,
    konum: (v) => locationOptions.find((o) => o.value === v)?.label ?? "Konum",
    tarih: (v) => DATE_OPTIONS.find((o) => o.value === v)?.label ?? "Tarih",
    oncelik: (v) => PRIORITY_OPTIONS.find((o) => o.value === v)?.label ?? "Öncelik",
    hepsi: () => "Tüketilen ve atılanlar da",
  };
  const active = KEYS.flatMap((k) => {
    const v = sp.get(k);
    return v ? [{ key: k, label: labelOf[k](v) }] : [];
  });
  const clear = Object.fromEntries(KEYS.map((k) => [k, null]));

  function openDrawer() {
    setDraft(Object.fromEntries([...KEYS, "gorunum"].map((k) => [k, sp.get(k) ?? ""])));
    setOpen(true);
  }
  const select = (key: Key, label: string, placeholder: string, options: { value: string; label: string }[]) => (
    <Field label={label} htmlFor={`filtre-${key}`}>
      <NativeSelect
        id={`filtre-${key}`}
        value={draft[key] ?? ""}
        onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
        placeholder={placeholder}
        options={options}
      />
    </Field>
  );

  return (
    <div className="space-y-2" aria-busy={pending}>
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <TextInput aria-label="Ara" placeholder="Ürün, kalem, konum" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
        </div>
        <Button variant="outline" className="h-12 bg-card" onClick={openDrawer} data-testid="inventory-filter">
          <SlidersHorizontal /> Filtrele
        </Button>
      </div>
      {active.length ? (
        <ul className="flex flex-wrap gap-2" aria-label="Açık filtreler">
          {active.map((f) => (
            <li key={f.key}>
              <button
                type="button"
                onClick={() => update({ [f.key]: null })}
                aria-label={`${f.label} filtresini kaldır`}
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-secondary px-4 text-sm font-medium text-secondary-foreground"
              >
                {f.label} <X className="size-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent className="max-h-[92dvh]">
          <DrawerHeader>
            <DrawerTitle>Filtrele</DrawerTitle>
            <DrawerDescription className="sr-only">Envanterde neyin, hangi düzende görüneceğini seçin.</DrawerDescription>
          </DrawerHeader>
          <div className="mx-auto w-full max-w-lg space-y-4 overflow-y-auto px-4 pb-2">
            <Field label="Grupla" htmlFor="filtre-gorunum">
              <NativeSelect
                id="filtre-gorunum"
                value={draft.gorunum ?? ""}
                onChange={(e) => setDraft({ ...draft, gorunum: e.target.value })}
                options={[
                  { value: "", label: "Kategoriye göre" },
                  { value: "konum", label: "Konuma göre" },
                ]}
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              {select("kategori", "Kategori", "Tümü", CATEGORIES.map((c) => ({ value: c as string, label: c })))}
              {select("konum", "Konum", "Tümü", locationOptions)}
              {select("tarih", "Tarih", "Tümü", DATE_OPTIONS)}
              {select("oncelik", "Öncelik", "Tümü", PRIORITY_OPTIONS)}
            </div>
            <label className="flex min-h-12 items-center gap-3">
              <input
                type="checkbox"
                className="size-5 accent-[var(--primary)]"
                checked={draft.hepsi === "1"}
                onChange={(e) => setDraft({ ...draft, hepsi: e.target.checked ? "1" : "" })}
              />
              Tüketilen ve atılanları da göster
            </label>
          </div>
          <DrawerFooter className="mx-auto w-full max-w-lg flex-row">
            {active.length ? (
              <Button
                variant="outline"
                className="h-12"
                onClick={() => {
                  update(clear);
                  setOpen(false);
                }}
              >
                Temizle
              </Button>
            ) : null}
            <Button
              className="h-12 flex-1"
              onClick={() => {
                update(draft);
                setOpen(false);
              }}
            >
              Uygula
            </Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    </div>
  );
}
