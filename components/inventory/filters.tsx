"use client";

import { Search, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { ChoiceChips, NativeSelect, TextInput } from "@/components/app/form";
import { Button } from "@/components/ui/button";
import { CATEGORIES, priorityLabel, priorityOrder } from "@/lib/i18n/tr";
import { dateStatusLabel } from "@/lib/inventory/status";

export function InventoryFilters({ locations }: { locations: { id: string; name: string }[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(sp.get("q") ?? "");

  function update(patch: Record<string, string | null>) {
    const next = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    startTransition(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }));
  }

  useEffect(() => {
    const t = setTimeout(() => {
      if ((sp.get("q") ?? "") !== q) update({ q: q || null });
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const active = ["kategori", "konum", "tarih", "oncelik", "q", "hepsi"].some((k) => sp.get(k));

  return (
    <div className="space-y-3" aria-busy={pending}>
      <ChoiceChips
        ariaLabel="Görünüm"
        options={[
          { value: "liste", label: "Kaleme göre" },
          { value: "konum", label: "Konuma göre" },
        ]}
        value={sp.get("gorunum") === "konum" ? "konum" : "liste"}
        onChange={(v) => update({ gorunum: v === "konum" ? "konum" : null })}
      />
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <TextInput aria-label="Ara" placeholder="Ara: ürün, kalem, konum" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <NativeSelect
          aria-label="Kategori"
          value={sp.get("kategori") ?? ""}
          onChange={(e) => update({ kategori: e.target.value || null })}
          placeholder="Tüm kategoriler"
          options={CATEGORIES.map((c) => ({ value: c, label: c }))}
        />
        <NativeSelect
          aria-label="Konum"
          value={sp.get("konum") ?? ""}
          onChange={(e) => update({ konum: e.target.value || null })}
          placeholder="Tüm konumlar"
          options={[...locations.map((l) => ({ value: l.id, label: l.name })), { value: "none", label: "Konumu olmayanlar" }]}
        />
        <NativeSelect
          aria-label="Tarih durumu"
          value={sp.get("tarih") ?? ""}
          onChange={(e) => update({ tarih: e.target.value || null })}
          placeholder="Tüm tarihler"
          options={(["expired", "soon", "none", "ok"] as const).map((s) => ({ value: s, label: dateStatusLabel[s] }))}
        />
        <NativeSelect
          aria-label="Öncelik"
          value={sp.get("oncelik") ?? ""}
          onChange={(e) => update({ oncelik: e.target.value || null })}
          placeholder="Tüm öncelikler"
          options={priorityOrder.map((p) => ({ value: p, label: priorityLabel[p] }))}
        />
      </div>
      <div className="flex items-center justify-between gap-2">
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-5 accent-[var(--primary)]"
            checked={sp.get("hepsi") === "1"}
            onChange={(e) => update({ hepsi: e.target.checked ? "1" : null })}
          />
          Tüketilen/atılanları da göster
        </label>
        {active ? (
          <Button
            variant="ghost"
            className="h-11"
            onClick={() => {
              setQ("");
              startTransition(() => router.replace(sp.get("gorunum") ? `${pathname}?gorunum=${sp.get("gorunum")}` : pathname));
            }}
          >
            <X /> Temizle
          </Button>
        ) : null}
      </div>
    </div>
  );
}
