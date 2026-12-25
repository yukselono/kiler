"use client";

/**
 * Ürün sayfaları arasında geçiş (SPEC §5.17): sola kaydırınca sonraki, sağa kaydırınca önceki ürün; aynı iş ok düğmeleriyle
 * de yapılır. Komşu ürünün adı parmakla birlikte kayarak gelir, sayfası yüklenince yerini alır.
 */
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, startTransition, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { useSwipe } from "@/components/app/use-swipe";
import { type SwipeSide, turnDistance } from "@/lib/swipe";
import { cn } from "@/lib/utils";

export interface PagerItem {
  id: string;
  title: string;
  /** Başlığın altındaki satır: kalem, kategori, öncelik */
  sub: string;
}

const KEY = "kiler:envanter-sirasi";
/** İki sayfa arasındaki boşluk: içeriğin iki yanındaki sayfa payı */
const GAP = 32;
/** Bağlantı yoksa ya da sayfa gelmezse içerik bu süre sonunda geri döner */
const GIVE_UP_MS = 8000;

/** Envanter süzülmüş ya da konuma göre dizilmişse o sıra bu sekmede hatırlanır; null: varsayılan sıra */
export function RememberOrder({ ids }: { ids: string[] | null }) {
  const value = ids?.join(",") ?? null;
  useEffect(() => {
    try {
      if (value) sessionStorage.setItem(KEY, value);
      else sessionStorage.removeItem(KEY);
    } catch {
      /* depolama kapalı: varsayılan sıra kullanılır */
    }
  }, [value]);
  return null;
}

function remembered(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

const never = () => () => {};

/** Bağlantı yokken geçmek, okunan ürünü kapatıp çevrimdışı sayfasını açardı: ürün yerinde kalır */
function offline(): boolean {
  if (navigator.onLine) return false;
  toast.info("Bağlantı yok; diğer ürünler açılamıyor.", { id: "urun-gecisi" });
  return true;
}

/** `items`: stoktaki bütün kayıtlar, envanterin varsayılan sırasıyla. */
export function LotPager({ id, items, children }: { id: string; items: PagerItem[]; children: ReactNode }) {
  const router = useRouter();
  const content = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const [going, setGoing] = useState<string | null>(null);

  const saved = useSyncExternalStore(never, remembered, () => null);
  const order = useMemo(() => {
    const ids = saved?.split(",") ?? [];
    if (!ids.includes(id)) return items;
    const byId = new Map(items.map((i) => [i.id, i]));
    return ids.flatMap((x) => byId.get(x) ?? []);
  }, [saved, items, id]);
  const at = order.findIndex((i) => i.id === id);
  const prev = at > 0 ? order[at - 1] : undefined;
  const next = at >= 0 ? order[at + 1] : undefined;
  const shown = going ? order.findIndex((i) => i.id === going) : at;

  function move(px: number, animate: boolean) {
    const el = content.current;
    if (!el) return;
    el.style.transition = animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "transform 220ms ease-out" : "none";
    el.style.transform = px ? `translateX(${px}px)` : "";
  }

  // Yeni ürün gelince ya da sayfa gizlenip yeniden gösterilince içerik yerinde başlar
  useLayoutEffect(() => {
    const el = content.current;
    return () => {
      window.clearTimeout(timer.current);
      busy.current = false;
      if (el) {
        el.style.transition = "none";
        el.style.transform = "";
      }
      setGoing(null);
    };
  }, [id]);

  function turn(side: SwipeSide) {
    const to = side === "left" ? next : prev;
    if (!to || offline()) return move(0, true);
    busy.current = true;
    move((side === "left" ? -1 : 1) * (content.current!.offsetWidth + GAP), true);
    timer.current = window.setTimeout(() => {
      busy.current = false;
      move(0, true);
      setGoing(null);
    }, GIVE_UP_MS);
    setGoing(to.id);
    // Geçmişe eklenmez: geri hareketi tek adımda envantere döner
    startTransition(() => router.replace(`/envanter/${to.id}`));
  }

  const swipe = useSwipe({
    enabled: !!(prev || next),
    busy,
    allowed: { right: !!prev, left: !!next },
    distance: turnDistance,
    ignore: "input, textarea, select",
    onStart() {
      // Sayfa aşağı kaydırılmışken komşunun adı ekranın üstünde görünsün
      const top = content.current?.getBoundingClientRect().top ?? 0;
      content.current?.style.setProperty("--peek-top", `${Math.max(0, 72 - top)}px`);
    },
    onMove: move,
    onCommit: turn,
  });

  const arrow = (item: PagerItem | undefined, label: string, Icon: typeof ChevronLeft, testId: string) =>
    item ? (
      <Link
        href={`/envanter/${item.id}`}
        replace
        onClick={(e) => {
          if (offline()) e.preventDefault();
        }}
        aria-label={`${label}: ${item.title}`}
        className="flex size-11 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
        data-testid={testId}
      >
        <Icon className="size-5" aria-hidden />
      </Link>
    ) : (
      <span className="flex size-11 items-center justify-center text-muted-foreground opacity-40" aria-hidden>
        <Icon className="size-5" />
      </span>
    );

  const peek = (item: PagerItem | undefined, side: string) =>
    item ? (
      <div aria-hidden className={cn("pointer-events-none absolute top-(--peek-top,0px) w-full space-y-2", side)}>
        <p className="text-2xl font-semibold tracking-tight">{item.title}</p>
        <p className="text-sm text-muted-foreground">{item.sub}</p>
      </div>
    ) : null;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <Link href="/envanter" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> Envanter
        </Link>
        {at >= 0 && order.length > 1 ? (
          <nav aria-label="Ürünler arasında geç" className="-mr-3 flex items-center text-sm text-muted-foreground" data-testid="lot-pager">
            {arrow(prev, "Önceki ürün", ChevronLeft, "lot-prev")}
            <span className="tabular-nums">
              {shown + 1} / {order.length}
            </span>
            {arrow(next, "Sonraki ürün", ChevronRight, "lot-next")}
          </nav>
        ) : null}
      </div>
      <div className="-mx-4 overflow-x-clip px-4">
        <div ref={content} className={cn("relative space-y-6", (prev || next) && "touch-pan-y touch-pinch-zoom")} data-testid="lot-page" {...swipe}>
          {children}
          {peek(prev, "right-[calc(100%+2rem)]")}
          {peek(next, "left-[calc(100%+2rem)]")}
        </div>
      </div>
    </div>
  );
}
