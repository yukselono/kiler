"use client";

/** "Ne almalı?": kalori eksiği için somut ürün önerisi (SPEC §5.3). Satırda örnek sepet, çekmecede adetler. */
import { ListPlus, Minus, Plus, ShoppingBasket } from "lucide-react";
import { useState } from "react";
import { setPicksAction, undoPicksAction } from "@/app/(app)/plan/actions";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { formatNumber } from "@/lib/i18n/tr";
import { mixKcal, pickMix, type PickOption, shelfText } from "@/lib/plan/picks";
import { cn } from "@/lib/utils";

export interface PicksData {
  options: PickOption[];
  /** Listede zaten duran öneriler: ad → adet */
  listed: Record<string, number>;
}

interface Props {
  planId: string;
  catalogItemId: string;
  name: string;
  gap: number;
  data: PicksData;
}

const kcal = (n: number) => `${formatNumber(n, 0)} kcal`;

export function Picks({ writable, ...p }: Props & { writable: boolean }) {
  const [open, setOpen] = useState(false);
  const { options, listed } = p.data;
  const onList = Object.keys(listed).length > 0;
  const counts = onList ? listed : pickMix(options, p.gap);
  const shown = options.filter((o) => counts[o.title]);
  return (
    <section className="rounded-xl bg-secondary/60 p-3" aria-label="Ne almalı?" data-testid="picks">
      <h4 className="font-semibold">{onList ? "Listenizde" : `${kcal(p.gap)} için ne almalı?`}</h4>
      <ul className="mt-1.5 space-y-1">
        {shown.map((o) => (
          <li key={o.title} className="grid grid-cols-[1fr_auto] items-baseline gap-3">
            <span className="min-w-0 break-words">{o.title}</span>
            <span className="font-medium tabular-nums">{counts[o.title]} adet</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-sm text-muted-foreground">
        Toplam ≈ {kcal(mixKcal(options, counts))}. {onList ? "" : "En dayanıklı ve kolay saklanan ürünlerden."}
      </p>
      {writable ? (
        <Button className="mt-3 h-11" onClick={() => setOpen(true)}>
          <ShoppingBasket /> {onList ? "Adetleri değiştir" : "Ürünleri seç"}
        </Button>
      ) : null}
      {open ? <PicksDrawer {...p} initial={counts} onList={onList} onClose={() => setOpen(false)} /> : null}
    </section>
  );
}

function PicksDrawer({ planId, catalogItemId, name, gap, data, initial, onList, onClose }: Props & { initial: Record<string, number>; onList: boolean; onClose: () => void }) {
  const [counts, setCounts] = useState(initial);
  const { pending, run } = useAction();
  const total = mixKcal(data.options, counts);
  const left = gap - total;
  const chosen = data.options.filter((o) => counts[o.title]);

  const bump = (title: string, by: number) => setCounts((c) => ({ ...c, [title]: Math.min(999, Math.max(0, (c[title] ?? 0) + by)) }));

  function save() {
    void run(() => setPicksAction(planId, catalogItemId, chosen.map((o) => ({ title: o.title, count: counts[o.title] }))), {
      success: `${chosen.length} ürün alışveriş listesinde.`,
      onSuccess: onClose,
      undo: (before) => ({ action: () => undoPicksAction(planId, catalogItemId, before), success: "Liste önceki haline döndü." }),
    });
  }

  return (
    <Drawer open onOpenChange={(o) => !o && onClose()}>
      <DrawerContent className="max-h-[92dvh]">
        <DrawerHeader>
          <DrawerTitle>Ne almalı?</DrawerTitle>
          <DrawerDescription>{name}. En dayanıklı ve saklaması en kolay olan üstte.</DrawerDescription>
        </DrawerHeader>
        <div className="mx-auto w-full max-w-2xl overflow-y-auto px-4 pb-2">
          <ul className="divide-y">
            {data.options.map((o) => {
              const n = counts[o.title] ?? 0;
              return (
                <li key={o.title} className="flex items-center gap-3 py-3" data-testid="pick">
                  <div className="min-w-0 flex-1">
                    <p className="leading-snug font-medium break-words">{o.title}</p>
                    <p className="text-sm text-muted-foreground">
                      ≈ {kcal(o.kcal)} · {shelfText(o.months)}
                    </p>
                    <p className="text-sm text-muted-foreground">{o.tip}</p>
                  </div>
                  <div className="flex shrink-0 items-center" role="group" aria-label={`${o.title} adedi`}>
                    <Button variant="outline" size="icon-lg" className="size-12" aria-label="Azalt" disabled={!n} onClick={() => bump(o.title, -1)}>
                      <Minus />
                    </Button>
                    <output className={cn("w-10 text-center text-lg font-semibold tabular-nums", !n && "text-muted-foreground")} aria-live="polite">
                      {n}
                    </output>
                    <Button variant="outline" size="icon-lg" className="size-12" aria-label="Artır" onClick={() => bump(o.title, 1)}>
                      <Plus />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="pt-2 pb-1 text-sm text-muted-foreground">
            Kaloriler ve süreler yaklaşıktır, markaya göre değişir. Ambalajdaki kaloriye ve tarihe, alerjisi olan varsa içindekilere bakın.
          </p>
        </div>
        <DrawerFooter className="mx-auto w-full max-w-2xl">
          <p className="flex items-baseline justify-between gap-3" data-testid="picks-total">
            <span className="tabular-nums">≈ {kcal(total)}</span>
            <span className={cn("font-medium tabular-nums", left <= 0 && "text-success")}>{left <= 0 ? "Eksiği karşılıyor" : `${kcal(left)} eksik kalır`}</span>
          </p>
          <Button className="h-12" disabled={pending || !chosen.length} onClick={save}>
            <ListPlus /> {onList ? "Listeyi güncelle" : "Listeye ekle"}
          </Button>
          <Button variant="outline" className="h-12" disabled={pending} onClick={onClose}>
            Vazgeç
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
