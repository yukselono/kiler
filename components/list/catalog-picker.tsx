"use client";

/**
 * Aranabilir katalog kalemi seçici (sipariş ya da liste satırını kaleme bağlamak için; SPEC §5.6, §5.7).
 * Düğmeye dokununca çekmece açılır; ada ya da kategoriye göre aranır (Türkçe harf ve büyük/küçük harf duyarsız).
 */
import { Link2, Link2Off, Search } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { TextInput } from "@/components/app/form";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { type PickerItem, searchCatalog } from "@/lib/catalog/picker";
import { cn } from "@/lib/utils";

export type { PickerItem };

export function CatalogPicker({
  items,
  value,
  onChange,
  label = "Katalog kalemi",
  initialQuery = "",
  placeholder = "Kaleme bağla (isteğe bağlı)",
  description = "Bağlı satır teslim alınınca bu kalemin stoğuna eklenir; harcama kalemin kategorisine yazılır.",
  clearable = true,
  className,
}: {
  items: readonly PickerItem[];
  value: string | null;
  onChange: (id: string | null) => void;
  label?: string;
  /** Arama kutusuna önerilen metin (ör. satırın adı) */
  initialQuery?: string;
  /** Kalem seçilmemişken düğmede yazan */
  placeholder?: string;
  /** Çekmecenin açıklaması */
  description?: string;
  /** false: seçim değiştirilebilir ama kaldırılamaz */
  clearable?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const inputId = useId();
  const current = value ? (items.find((i) => i.id === value) ?? null) : null;
  const results = useMemo(() => searchCatalog(items, query), [items, query]);

  function openPicker() {
    // Önerilen metin hiçbir kaleme uymuyorsa boş sonuç yerine bütün kalemler görünsün
    setQuery(!current && searchCatalog(items, initialQuery).length ? initialQuery : "");
    setOpen(true);
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className={cn("h-12 w-full justify-start gap-2 text-left font-normal", className)}
        onClick={openPicker}
        aria-label={`${label}: ${current ? current.name : clearable ? "bağlı değil" : "seçilmedi"}`}
        data-testid="catalog-picker"
      >
        {current ? <Link2 className="text-primary" /> : <Link2Off className="text-muted-foreground" />}
        <span className="min-w-0 flex-1 truncate">{current ? current.name : placeholder}</span>
        {current ? <span className="shrink-0 text-xs text-muted-foreground">{current.category}</span> : null}
      </Button>
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent className="max-h-[92dvh]">
          <DrawerHeader>
            <DrawerTitle>{label}</DrawerTitle>
            <DrawerDescription>{description}</DrawerDescription>
          </DrawerHeader>
          <div className="space-y-3 px-4 pb-6">
            <label htmlFor={inputId} className="sr-only">
              Kalem ara
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <TextInput
                id={inputId}
                type="search"
                autoComplete="off"
                placeholder="Ara: su, pil, kartuş…"
                className="pl-9"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                data-testid="catalog-picker-search"
              />
            </div>
            <ul className="max-h-[50dvh] space-y-1 overflow-y-auto" role="listbox" aria-label="Kalemler">
              {value && clearable ? (
                <li>
                  <button
                    type="button"
                    role="option"
                    aria-selected={false}
                    className="flex min-h-12 w-full items-center gap-2 rounded-xl px-3 text-left text-sm text-destructive hover:bg-muted"
                    onClick={() => {
                      onChange(null);
                      setOpen(false);
                    }}
                  >
                    <Link2Off className="size-4" aria-hidden /> Bağlantıyı kaldır
                  </button>
                </li>
              ) : null}
              {results.map((i) => (
                <li key={i.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={i.id === value}
                    className={cn(
                      "flex min-h-12 w-full items-center justify-between gap-2 rounded-xl px-3 text-left text-sm hover:bg-muted",
                      i.id === value && "bg-primary/10 font-medium",
                    )}
                    onClick={() => {
                      onChange(i.id);
                      setOpen(false);
                    }}
                  >
                    <span className="min-w-0">{i.name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{i.category}</span>
                  </button>
                </li>
              ))}
              {results.length === 0 ? <li className="p-3 text-sm text-muted-foreground">Eşleşen kalem yok.</li> : null}
            </ul>
          </div>
        </DrawerContent>
      </Drawer>
    </>
  );
}
