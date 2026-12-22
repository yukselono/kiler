"use client";

/** "Ne kesildi?": büyük tür düğmeleri; onay düğmeleri telefonda başparmağın altında, ekranın dibinde durur. */
import { Activity, Droplets, Flame, type LucideIcon, WifiOff, ZapOff } from "lucide-react";
import { useState } from "react";
import { OUTAGE_TYPE_LABEL, OUTAGE_TYPES, type OutageType } from "@/lib/outage/types";
import { cn } from "@/lib/utils";

const ICON: Record<OutageType, LucideIcon> = { elektrik: ZapOff, su: Droplets, dogalgaz: Flame, iletisim: WifiOff, deprem: Activity };

const bar = "flex min-h-15 items-center justify-center rounded-xl px-4 text-[1.0625rem] font-semibold";

export function OutagePicker({
  editing,
  initial,
  onCancel,
  onSubmit,
}: {
  /** Süren kesintinin türleri değiştiriliyor */
  editing: boolean;
  initial: OutageType[];
  /** Düzenlerken geri döner; yeni kesintide panoya giden bağlantı gösterilir */
  onCancel: () => void;
  onSubmit: (types: OutageType[]) => void;
}) {
  const [picked, setPicked] = useState<OutageType[]>(initial);
  const none = picked.length === 0;
  return (
    <section aria-labelledby="kesinti-turu" className="space-y-4" data-outage-bar>
      <div>
        <h1 id="kesinti-turu" className="text-[1.75rem] leading-tight font-semibold tracking-tight lg:text-4xl">
          Ne kesildi?
        </h1>
        <p className="mt-1 text-muted-foreground">Birden çok seçebilirsiniz. İnternet gerekmez; işaretler bu cihazda kalır.</p>
      </div>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-5 lg:gap-3">
        {OUTAGE_TYPES.map((t) => {
          const on = picked.includes(t);
          const Icon = ICON[t];
          return (
            <button
              key={t}
              type="button"
              aria-pressed={on}
              onClick={() => setPicked((p) => (p.includes(t) ? p.filter((x) => x !== t) : [...p, t]))}
              className={cn(
                "flex min-h-18 items-center gap-3 rounded-xl border-2 bg-card px-4 text-left text-[1.0625rem] leading-tight font-medium",
                on ? "border-destructive bg-[color-mix(in_oklch,var(--destructive)_9%,var(--card))] text-destructive" : "border-input",
                t === "deprem" && "col-span-2 lg:col-span-1",
              )}
            >
              <Icon className="size-6 shrink-0" aria-hidden />
              {OUTAGE_TYPE_LABEL[t]}
            </button>
          );
        })}
      </div>
      <div className="no-print pb-safe fixed inset-x-0 bottom-(--alt-kenar) z-40 border-t bg-card lg:static lg:border-0 lg:bg-transparent">
        <div className="mx-auto grid max-w-2xl grid-cols-[1fr_2fr] gap-2 p-3 lg:mx-0 lg:max-w-md lg:p-0">
          {editing ? (
            <button type="button" onClick={onCancel} className={cn(bar, "border bg-card hover:bg-muted")}>
              Vazgeç
            </button>
          ) : (
            <a href="/pano" className={cn(bar, "border bg-card hover:bg-muted")}>
              Vazgeç
            </a>
          )}
          <button
            type="button"
            disabled={none}
            onClick={() => onSubmit(picked)}
            className={cn(bar, "bg-emergency text-white hover:bg-emergency/90 disabled:bg-secondary disabled:text-muted-foreground")}
          >
            {none ? "Birini seçin" : editing ? "Kaydet" : "Başlat"}
          </button>
        </div>
      </div>
    </section>
  );
}
