"use client";

/**
 * Kaydırılabilir satır (dokunmatik): sağa "tamam", sola "çıkar". Eşik geçilince zemin dolu renge döner; parmak kalkınca işlem yapılır.
 * Kaydırma yalnızca kısayoldur: aynı işlem satırdaki düğme ya da ürün sayfasından da yapılabilir ve "Geri al" ile döner.
 */
import type { LucideIcon } from "lucide-react";
import { type ComponentProps, type ReactNode, useEffect, useRef } from "react";
import { commitDistance, type SwipeSide } from "@/lib/swipe";
import { cn } from "@/lib/utils";
import { markSwipeLearned } from "./swipe-hint";
import { useSwipe } from "./use-swipe";

export interface SwipeAction {
  label: string;
  icon: LucideIcon;
  /** Satır yerinde kalır (ör. turda "Doğru"): kayıp gitmez, hemen yerine döner */
  stays?: boolean;
  /** Silme değil erteleme gibi: kırmızı yerine sakin renk */
  calm?: boolean;
  /** Başarıda `true` döner; hata olursa satır yerine geri gelir */
  run: () => Promise<boolean>;
}

/** İşlem başarılı oldu ama satır sayfada kaldıysa (ör. hemen geri alındı) bu süre sonunda yerine gelir */
const RETURN_MS = 1500;
const EASE = "transform 200ms ease-out";

const calmTone = "bg-muted text-foreground data-armed:bg-primary data-armed:text-primary-foreground";

const tone: Record<SwipeSide, string> = {
  right: "justify-start bg-success/15 text-success data-armed:bg-success data-armed:text-success-foreground",
  left: "justify-end bg-destructive/10 text-destructive data-armed:bg-destructive data-armed:text-background",
};

export function SwipeRow({
  right,
  left,
  disabled,
  className,
  contentClassName,
  children,
  ...props
}: { right?: SwipeAction; left?: SwipeAction; disabled?: boolean; contentClassName?: string; children: ReactNode } & ComponentProps<"li">) {
  const content = useRef<HTMLDivElement>(null);
  const layers = useRef<Record<SwipeSide, HTMLDivElement | null>>({ right: null, left: null });
  const busy = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const enabled = !disabled && !!(right || left);
  const allowed = { right: !!right, left: !!left };

  function move(px: number, animate: boolean) {
    const el = content.current;
    if (!el) return;
    el.style.transition = animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? EASE : "none";
    el.style.transform = px ? `translateX(${px}px)` : "";
    for (const side of ["right", "left"] as const) {
      const layer = layers.current[side];
      if (!layer) continue;
      // Kapanırken renk satırla birlikte örtülsün diye katman açık kalır
      if (px) layer.style.visibility = (px > 0) === (side === "right") ? "visible" : "hidden";
      layer.toggleAttribute("data-armed", !!px && (px > 0) === (side === "right") && Math.abs(px) >= commitDistance(el.offsetWidth));
    }
  }

  async function commit(side: SwipeSide) {
    const action = side === "right" ? right : left;
    const el = content.current;
    if (!action || !el || busy.current) return move(0, true);
    markSwipeLearned();
    if (action.stays) {
      move(0, true);
      void action.run();
      return;
    }
    busy.current = true;
    move((side === "right" ? 1 : -1) * el.offsetWidth, true);
    const ok = await action.run().catch(() => false);
    const back = () => {
      busy.current = false;
      move(0, true);
    };
    if (ok) timer.current = window.setTimeout(back, RETURN_MS);
    else back();
  }

  const swipe = useSwipe({ enabled, busy, allowed, onMove: move, onCommit: (side) => void commit(side) });

  const layer = (side: SwipeSide, action: SwipeAction | undefined) => {
    if (!action) return null;
    const Icon = action.icon;
    return (
      <div
        ref={(el) => {
          layers.current[side] = el;
        }}
        aria-hidden
        className={cn("invisible absolute inset-0 flex items-center gap-2 px-5 font-semibold transition-colors", tone[side], action.calm && calmTone)}
      >
        <Icon className="size-5" /> {action.label}
      </div>
    );
  };

  return (
    <li className={cn("relative overflow-hidden", className)} {...props}>
      {enabled ? layer("right", right) : null}
      {enabled ? layer("left", left) : null}
      <div
        ref={content}
        className={cn("relative bg-card", enabled && "touch-pan-y", contentClassName)}
        {...swipe}
      >
        {children}
      </div>
    </li>
  );
}
