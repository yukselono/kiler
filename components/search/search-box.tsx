"use client";

/**
 * Genel arama kutusu: yazdıkça (kısa bir beklemeyle) adresteki `q` güncellenir, sonuçları sunucu sayfası çizer.
 * Adres değiştiği için geri tuşu ve paylaşılan bağlantı aynı aramayı açar.
 */
import { Loader2, Search, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { TextInput } from "@/components/app/form";

export function SearchBox({ initial }: { initial: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [q, setQ] = useState(initial);
  const [pending, startTransition] = useTransition();
  const sent = useRef(initial);

  useEffect(() => {
    const t = setTimeout(() => {
      const next = q.trim();
      if (next === sent.current) return;
      sent.current = next;
      startTransition(() => router.replace(next ? `${pathname}?q=${encodeURIComponent(next)}` : pathname, { scroll: false }));
    }, 250);
    return () => clearTimeout(t);
  }, [q, pathname, router]);

  return (
    <form role="search" className="relative" onSubmit={(e) => e.preventDefault()}>
      <Search className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <TextInput
        type="search"
        aria-label="Ara"
        placeholder="Ürün, konum, liste ya da sayfa"
        autoFocus
        enterKeyHint="search"
        autoComplete="off"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        className="h-14 pr-12 pl-11 text-base [&::-webkit-search-cancel-button]:appearance-none"
        data-testid="search-input"
      />
      <span className="absolute top-1/2 right-2 -translate-y-1/2">
        {pending ? (
          <Loader2 className="m-3 size-5 animate-spin text-muted-foreground" aria-label="Aranıyor" />
        ) : q ? (
          <button type="button" aria-label="Temizle" onClick={() => setQ("")} className="flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted">
            <X className="size-5" aria-hidden />
          </button>
        ) : null}
      </span>
    </form>
  );
}
