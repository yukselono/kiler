"use client";

/**
 * Kaydırılabilir satır (dokunmatik): sağa "tamam", sola "çıkar". Eşik geçilince zemin dolu renge döner; parmak kalkınca işlem yapılır.
 * Kaydırma yalnızca kısayoldur: aynı işlem satırdaki düğme ya da ürün sayfasından da yapılabilir ve "Geri al" ile döner.
 */
import type { LucideIcon } from "lucide-react";
import { type ComponentProps, type PointerEvent, type ReactNode, useEffect, useRef } from "react";
import { commitDistance, startsAtEdge, swipeAxis, swipeOffset, swipeResult, type SwipeSide } from "@/lib/swipe";
import { cn } from "@/lib/utils";
import { markSwipeLearned } from "./swipe-hint";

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

interface Drag {
  id: number;
  x: number;
  y: number;
  dx: number;
  swiping: boolean;
  lastX: number;
  lastT: number;
  speed: number;
  width: number;
}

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
  const drag = useRef<Drag | null>(null);
  const busy = useRef(false);
  const swallowClick = useRef(false);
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

  function onPointerDown(e: PointerEvent) {
    swallowClick.current = false;
    if (!enabled || busy.current || e.pointerType === "mouse" || !e.isPrimary || startsAtEdge(e.clientX, window.innerWidth)) return;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, swiping: false, lastX: e.clientX, lastT: e.timeStamp, speed: 0, width: e.currentTarget.clientWidth };
  }

  function onPointerMove(e: PointerEvent) {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    const dx = e.clientX - d.x;
    if (!d.swiping) {
      const axis = swipeAxis(dx, e.clientY - d.y);
      if (axis === "scroll") drag.current = null;
      if (axis !== "swipe") return;
      d.swiping = true;
      swallowClick.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const dt = e.timeStamp - d.lastT;
    if (dt > 0) d.speed = (e.clientX - d.lastX) / dt;
    d.lastX = e.clientX;
    d.lastT = e.timeStamp;
    d.dx = dx;
    move(swipeOffset(dx, allowed), false);
  }

  function onPointerUp(e: PointerEvent) {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    if (!d.swiping) return;
    // Parmak durup beklediyse son hız geçersizdir
    const speed = e.timeStamp - d.lastT > 80 ? 0 : d.speed;
    const side = swipeResult(d.dx, speed, d.width, allowed);
    if (side) void commit(side);
    else move(0, true);
  }

  function onPointerCancel(e: PointerEvent) {
    if (drag.current?.id !== e.pointerId) return;
    drag.current = null;
    move(0, true);
  }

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
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onDragStart={enabled ? (e) => e.preventDefault() : undefined}
        onClickCapture={(e) => {
          if (!swallowClick.current) return;
          swallowClick.current = false;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {children}
      </div>
    </li>
  );
}
