"use client";

/**
 * Mutfak "Tüket" modu: barkodu okut → aynı ürünün son tarihi en yakın lotundan (FEFO) düş. Miktar varsayılan
 * 1 paket. Bağlantı gerekmez: lotlar cihazdaki depodan okunur, değişiklik kuyruğa yazılır ve bağlantı gelince
 * eşitlenir. Her tüketimde "Geri al" düğmeli bildirim.
 */
import { Loader2, Minus, PackageMinus, Plus, Search, WifiOff } from "lucide-react";
import { useMemo, useState } from "react";
import { useOnline } from "@/components/app/offline-banner";
import { useConsume } from "@/components/kesinti/use-consume";
import { useDeviceToday } from "@/components/kesinti/emergency-store";
import { Scanner } from "@/components/tur/scanner";
import { useSyncToasts } from "@/components/tur/sync-agent";
import { Button } from "@/components/ui/button";
import { formatLotDate, normalizeTr } from "@/lib/dates";
import { formatNumber } from "@/lib/i18n/tr";
import { productTitle } from "@/lib/inventory/title";
import { findOfflineProduct } from "@/lib/offline/barcode";
import { consumeCandidates } from "@/lib/offline/consume";
import { getOfflineDb, type OfflineLot } from "@/lib/offline/db";
import { useOfflineStore, useSyncMeta, useTourData } from "@/lib/offline/hooks";
import { lotTitle, packText, quantityStep } from "@/lib/offline/view";
import { EAN_PATTERN } from "@/lib/sync/protocol";

type Choice = { productId: string | null; catalogItemId: string | null; label: string; code?: string };

export function ConsumeApp({
  householdId,
  userId,
  role,
  today: serverToday,
  timezone,
}: {
  householdId: string;
  userId: string;
  role: "owner" | "editor" | "viewer";
  today: string;
  timezone: string;
}) {
  const store = useOfflineStore(householdId, userId);
  const ready = store.status === "ready";
  useSyncToasts();
  const online = useOnline();
  const meta = useSyncMeta();
  const data = useTourData(ready);
  const today = useDeviceToday(serverToday, timezone);
  const canEdit = role !== "viewer";
  const { consume } = useConsume({ householdId, userId, today, canEdit });

  const [picked, setPicked] = useState<Choice | null>(null);
  const [packs, setPacks] = useState(1);
  const [looking, setLooking] = useState(false);
  const [notFound, setNotFound] = useState<string | null>(null);
  const [manual, setManual] = useState("");
  const [query, setQuery] = useState("");

  const candidates = useMemo(() => (data && picked ? consumeCandidates(data.lots, picked) : null), [data, picked]);
  const first: OfflineLot | null = candidates?.lots[0] ?? null;
  const item = first ? (data?.catalogById.get(first.catalogItemId) ?? null) : null;
  const product = first?.productId ? (data?.productById.get(first.productId) ?? null) : null;
  const stepOf = (l: OfflineLot) =>
    quantityStep(l.unit, l.productId ? (data?.productById.get(l.productId) ?? null) : null, data?.catalogById.get(l.catalogItemId) ?? null);
  const availablePacks = candidates ? candidates.lots.reduce((s, l) => s + l.quantity / stepOf(l), 0) : 0;

  /** Stoktaki ürün/kalemler (elle seçim için) */
  const choices = useMemo(() => {
    if (!data) return [];
    const seen = new Map<string, Choice>();
    for (const l of data.lots) {
      if (l.status !== "active" && l.status !== "opened") continue;
      const p = l.productId ? (data.productById.get(l.productId) ?? null) : null;
      const c = data.catalogById.get(l.catalogItemId) ?? null;
      const key = p ? `p:${p.id}` : `c:${l.catalogItemId}`;
      if (!seen.has(key)) seen.set(key, { productId: p?.id ?? null, catalogItemId: l.catalogItemId, label: lotTitle(c, p) });
    }
    const q = normalizeTr(query.trim());
    return [...seen.values()]
      .filter((x) => !q || normalizeTr(x.label).includes(q))
      .sort((a, b) => a.label.localeCompare(b.label, "tr"))
      .slice(0, 30);
  }, [data, query]);

  const lookup = async (raw: string) => {
    const code = raw.replace(/\s+/g, "");
    if (!EAN_PATTERN.test(code)) {
      setNotFound("Barkod 8–14 haneli olmalı.");
      return;
    }
    setLooking(true);
    setNotFound(null);
    try {
      const p = await findOfflineProduct(getOfflineDb(), householdId, code);
      if (!p) {
        setNotFound(`${code}: bu barkod stoktaki ürünlerde yok. Aşağıdan elle seçin.`);
        return;
      }
      setPacks(1);
      setPicked({ productId: p.id, catalogItemId: p.catalogItemId, label: productTitle(p), code });
    } finally {
      setLooking(false);
    }
  };

  const confirm = async () => {
    if (!candidates || candidates.lots.length === 0 || !picked) return;
    const out = await consume({ lotIds: candidates.lots.map((l) => l.id), packs, stepOf, title: picked.label });
    if (out && out.steps.length) {
      setPicked(null);
      setPacks(1);
      setManual("");
    }
  };

  if (store.status === "unsupported") {
    return <p className="rounded-xl border p-4 text-sm">{store.error}</p>;
  }
  if (!ready || !data || meta === undefined) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-sm text-muted-foreground" role="status">
        <Loader2 className="size-8 animate-spin" aria-hidden /> Hazırlanıyor…
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-8">
      <header className="space-y-1">
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <PackageMinus className="size-6" aria-hidden /> Tüket
        </h1>
        <p className="text-sm text-muted-foreground">Kullandığınız ürünün barkodunu okutun; son tarihi en yakın lottan düşülür.</p>
        {!online ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <WifiOff className="size-4" aria-hidden /> Çevrimdışı: değişiklikler cihazda bekler, bağlantı gelince eşitlenir.
          </p>
        ) : null}
        {!canEdit ? <p className="rounded-xl border bg-muted p-3 text-sm">İzleyici rolündesiniz; tüketim kaydedemezsiniz.</p> : null}
      </header>

      {picked ? (
        <section className="space-y-3 rounded-2xl border-2 border-primary/40 p-4" aria-labelledby="secilen">
          <h2 id="secilen" className="text-lg font-semibold">
            {picked.label}
          </h2>
          {first ? (
            <>
              <p className="text-sm text-muted-foreground">
                Önce bu lottan: {lotTitle(item, product)}
                {packText(product) ? ` (${packText(product)})` : ""} · {formatNumber(first.quantity, 2)} {first.unit}
                {first.expiresOn ? ` · ${first.dateType !== "none" ? `${first.dateType} ` : ""}${formatLotDate(first.expiresOn, first.datePrecision)}` : ""}
                {first.status === "opened" ? " · açık" : ""}
              </p>
              {candidates?.matchedBy === "item" ? (
                <p className="text-xs text-muted-foreground">Bu ürünün kendi kaydı yok; aynı kalemdeki diğer ürünlerden düşülecek.</p>
              ) : null}
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium" id="paket-etiket">
                  Kaç paket?
                </span>
                <div className="flex items-center gap-2" role="group" aria-labelledby="paket-etiket">
                  <Button type="button" variant="outline" className="size-12" aria-label="Bir azalt" disabled={packs <= 1} onClick={() => setPacks((p) => Math.max(1, p - 1))}>
                    <Minus aria-hidden />
                  </Button>
                  <output className="w-10 text-center text-xl font-semibold tabular-nums" aria-live="polite">
                    {packs}
                  </output>
                  <Button type="button" variant="outline" className="size-12" aria-label="Bir artır" onClick={() => setPacks((p) => p + 1)}>
                    <Plus aria-hidden />
                  </Button>
                </div>
              </div>
              {packs > availablePacks + 1e-9 ? (
                <p className="text-sm text-destructive">Stokta yaklaşık {formatNumber(availablePacks, 1)} paket var; fazlası düşülemez.</p>
              ) : null}
              <div className="grid grid-cols-2 gap-2">
                <Button type="button" variant="outline" className="h-12" onClick={() => setPicked(null)}>
                  Vazgeç
                </Button>
                <Button type="button" className="h-12" disabled={!canEdit} onClick={() => void confirm()}>
                  Tüket
                </Button>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm">Stokta bu ürünün tüketilecek lotu yok (tükenmiş ya da yalnızca acil çantada).</p>
              <Button type="button" variant="outline" className="h-12 w-full" onClick={() => setPicked(null)}>
                Başka ürün
              </Button>
            </>
          )}
        </section>
      ) : (
        <>
          <Scanner
            kinds={["barcode"]}
            paused={looking}
            onDetected={(hit) => void lookup(hit.text)}
            hint="Barkodu çerçeveye getirin"
            fallback="Barkodu aşağıya yazabilir ya da listeden seçebilirsiniz."
          />
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void lookup(manual);
            }}
          >
            <label htmlFor="tuket-ean" className="sr-only">
              Barkod numarası
            </label>
            <input
              id="tuket-ean"
              inputMode="numeric"
              autoComplete="off"
              placeholder="Barkod numarası"
              value={manual}
              onChange={(e) => setManual(e.target.value)}
              className="h-12 min-w-0 flex-1 rounded-lg border bg-background px-3"
            />
            <Button type="submit" className="h-12" disabled={looking}>
              Bul
            </Button>
          </form>
          {notFound ? (
            <p role="alert" className="text-sm text-destructive">
              {notFound}
            </p>
          ) : null}

          <section className="space-y-2" aria-labelledby="elle-sec">
            <h2 id="elle-sec" className="font-semibold">
              Ya da listeden seçin
            </h2>
            <label className="relative block">
              <span className="sr-only">Ürün ara</span>
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <input
                type="search"
                placeholder="Ürün ara"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="h-12 w-full rounded-lg border bg-background pl-9 pr-3"
              />
            </label>
            <ul className="divide-y rounded-2xl border">
              {choices.map((c) => (
                <li key={`${c.productId ?? ""}:${c.catalogItemId ?? ""}`}>
                  <button
                    type="button"
                    className="flex min-h-12 w-full items-center px-3 text-left text-sm hover:bg-muted"
                    onClick={() => {
                      setPacks(1);
                      setPicked(c);
                    }}
                  >
                    {c.label}
                  </button>
                </li>
              ))}
              {choices.length === 0 ? <li className="p-3 text-sm text-muted-foreground">Eşleşen ürün yok.</li> : null}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
