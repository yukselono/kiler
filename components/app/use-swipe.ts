"use client";

/** Yatay kaydırma hareketi (dokunmatik): yönü ayırır, içeriği parmakla taşır, bırakınca kararı verir (lib/swipe.ts). */
import { type DragEvent, type MouseEvent, type PointerEvent, type RefObject, useRef } from "react";
import { commitDistance, startsAtEdge, swipeAxis, swipeOffset, swipeResult, type SwipeSide } from "@/lib/swipe";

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

export function useSwipe({
  enabled,
  busy,
  allowed,
  distance = commitDistance,
  ignore,
  onStart,
  onMove,
  onCommit,
}: {
  enabled: boolean;
  /** Önceki işlem sürerken yeni hareket başlamaz */
  busy: RefObject<boolean>;
  allowed: Record<SwipeSide, boolean>;
  /** Genişliğe göre işlemin gerçekleşeceği mesafe */
  distance?: (width: number) => number;
  /** Bu seçiciye uyan öğede başlayan dokunuş sayılmaz */
  ignore?: string;
  onStart?: () => void;
  onMove: (px: number, animate: boolean) => void;
  onCommit: (side: SwipeSide) => void;
}) {
  const drag = useRef<Drag | null>(null);
  const swallowClick = useRef(false);

  return {
    onPointerDown(e: PointerEvent) {
      swallowClick.current = false;
      if (!enabled || busy.current || e.pointerType === "mouse" || !e.isPrimary || startsAtEdge(e.clientX, window.innerWidth)) return;
      // React olayları portaldan da yükselir: içerikten açılan çekmecedeki dokunuş buraya ait değildir
      const target = e.target as Element;
      if (!e.currentTarget.contains(target) || (ignore && target.closest(ignore))) return;
      drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, swiping: false, lastX: e.clientX, lastT: e.timeStamp, speed: 0, width: e.currentTarget.clientWidth };
    },
    onPointerMove(e: PointerEvent) {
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
        onStart?.();
      }
      const dt = e.timeStamp - d.lastT;
      if (dt > 0) d.speed = (e.clientX - d.lastX) / dt;
      d.lastX = e.clientX;
      d.lastT = e.timeStamp;
      d.dx = dx;
      onMove(swipeOffset(dx, allowed), false);
    },
    onPointerUp(e: PointerEvent) {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      drag.current = null;
      if (!d.swiping) return;
      // Parmak durup beklediyse son hız geçersizdir
      const speed = e.timeStamp - d.lastT > 80 ? 0 : d.speed;
      const side = swipeResult(d.dx, speed, d.width, allowed, distance(d.width));
      if (side) onCommit(side);
      else onMove(0, true);
    },
    onPointerCancel(e: PointerEvent) {
      if (drag.current?.id !== e.pointerId) return;
      drag.current = null;
      onMove(0, true);
    },
    onDragStart: enabled ? (e: DragEvent) => e.preventDefault() : undefined,
    onClickCapture(e: MouseEvent) {
      if (!swallowClick.current) return;
      swallowClick.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}
