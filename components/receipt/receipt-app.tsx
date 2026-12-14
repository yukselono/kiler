"use client";

/**
 * Fişten toplu ekleme (SPEC §5.15): fotoğraf(lar) → okuma (/api/fis-oku) → satırları gözden geçirme → stoğa ekleme.
 * Kalemle eşleşen satırlar seçili gelir; eşleşmeyenler için kalem seçilebilir ya da satır atlanır. Hiçbir şey
 * "Stoğa ekle"ye basılmadan yazılmaz.
 */
import { Camera, CheckCircle2, ImagePlus, Loader2, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { addReceiptAction } from "@/app/(app)/envanter/actions";
import { Field, NativeSelect, StickyActions, TextInput } from "@/components/app/form";
import { showSettledToast } from "@/components/app/settled-toast";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { type PreparedPhoto, preparePhoto, readReceiptPhotos } from "@/lib/ai/photo-client";
import { formatNumber } from "@/lib/i18n/tr";
import { RECEIPT_MAX_EDGE, RECEIPT_MAX_IMAGES, type ReceiptReading, receiptLineQuantity } from "@/lib/receipt/lines";
import { cn } from "@/lib/utils";

interface Option {
  id: string;
  name: string;
  category: string;
}

interface Row {
  key: string;
  include: boolean;
  text: string;
  label: string;
  catalogItemId: string;
  quantity: string;
  unit: string;
  price: number | null;
}

type Phase = "pick" | "review" | "saved";

const parseQty = (s: string) => {
  const n = Number(s.replace(",", ".").trim());
  return Number.isFinite(n) && n > 0 ? n : null;
};

function toRows(reading: ReceiptReading): Row[] {
  return reading.lines.map((l, i) => {
    const q = receiptLineQuantity(l);
    return {
      key: String(i),
      include: !!l.catalogItemId,
      text: l.text,
      label: [l.brand, l.name].filter(Boolean).join(" ") || l.text,
      catalogItemId: l.catalogItemId ?? "",
      quantity: String(q.quantity).replace(".", ","),
      unit: q.unit,
      price: l.totalPrice,
    };
  });
}

export function ReceiptApp({
  householdId,
  today,
  catalog,
  locations,
}: {
  householdId: string;
  today: string;
  catalog: Option[];
  locations: { id: string; name: string }[];
}) {
  const [phase, setPhase] = useState<Phase>("pick");
  const [photos, setPhotos] = useState<PreparedPhoto[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [read, setRead] = useState<ReceiptReading | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [locationId, setLocationId] = useState(locations.length === 1 ? locations[0].id : "");
  const [acquiredOn, setAcquiredOn] = useState(today);
  const [saved, setSaved] = useState<{ created: number; listed: number } | null>(null);
  const { pending, run } = useAction();

  const options = useMemo(
    () => [...catalog].sort((a, b) => a.name.localeCompare(b.name, "tr")).map((c) => ({ value: c.id, label: `${c.name} (${c.category})` })),
    [catalog],
  );
  const chosen = rows.filter((r) => r.include && r.catalogItemId);

  const addPhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(null);
    setPreparing(true);
    try {
      const room = RECEIPT_MAX_IMAGES - photos.length;
      const next = await Promise.all([...files].slice(0, room).map((f) => preparePhoto(f, RECEIPT_MAX_EDGE)));
      setPhotos((p) => [...p, ...next].slice(0, RECEIPT_MAX_IMAGES));
      if (files.length > room) setError(`En fazla ${RECEIPT_MAX_IMAGES} fotoğraf: uzun fişi üç parçada çekin.`);
    } catch {
      setError("Fotoğraf açılamadı. Başka bir fotoğraf deneyin.");
    } finally {
      setPreparing(false);
    }
  };

  const readPhotos = async () => {
    setError(null);
    setReading(true);
    const res = await readReceiptPhotos(
      photos.map((p) => p.blob),
      householdId,
    );
    setReading(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setRemaining(res.remaining);
    if (!res.reading.isReceipt || res.reading.lines.length === 0) {
      setError("Fotoğrafta okunabilir bir fiş görünmüyor. Fişi düz bir yüzeyde, iyi ışıkta ve yakından çekin.");
      return;
    }
    setRead(res.reading);
    setRows(toRows(res.reading));
    if (res.reading.purchasedOn) setAcquiredOn(res.reading.purchasedOn);
    setPhase("review");
  };

  const update = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const save = () => {
    const bad = chosen.find((r) => parseQty(r.quantity) === null);
    if (bad) {
      setError(`“${bad.label}” için miktar girin.`);
      return;
    }
    setError(null);
    void run(
      () =>
        addReceiptAction({
          locationId: locationId || null,
          acquiredOn,
          store: read?.store ?? null,
          rows: chosen.map((r) => ({ catalogItemId: r.catalogItemId, quantity: parseQty(r.quantity)!, unit: r.unit, price: r.price, text: r.text })),
        }),
      {
        success: (d) => (d.settled.length ? null : `${d.created} ürün stoğa eklendi.`),
        onSuccess: (d) => {
          showSettledToast(d.settled);
          setSaved({ created: d.created, listed: d.settled.length });
          setPhase("saved");
        },
      },
    );
  };

  const reset = () => {
    setPhotos([]);
    setRows([]);
    setRead(null);
    setSaved(null);
    setError(null);
    setAcquiredOn(today);
    setPhase("pick");
  };

  if (phase === "saved" && saved) {
    return (
      <section className="space-y-4" data-testid="receipt-saved">
        <div className="space-y-1 rounded-2xl border border-success/40 bg-success/10 p-4">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <CheckCircle2 className="size-6 text-success" aria-hidden /> {saved.created} ürün stoğa eklendi
          </h2>
          {saved.listed ? <p className="text-sm">Alışveriş listesinden {saved.listed} kalem düştü.</p> : null}
          <p className="text-sm">Fişte son kullanma tarihi yok: tarihleri tur modunda, rafın önünde girin.</p>
        </div>
        <div className="grid gap-2">
          <Button asChild className="h-12">
            <Link href={locationId ? `/tur/${locationId}` : "/tur"}>Tarihleri tur modunda gir</Link>
          </Button>
          <Button asChild variant="outline" className="h-12">
            <Link href="/envanter">Envantere git</Link>
          </Button>
          <Button variant="ghost" className="h-12" onClick={reset}>
            Yeni fiş oku
          </Button>
        </div>
      </section>
    );
  }

  if (phase === "review" && read) {
    const matched = rows.filter((r) => r.catalogItemId).length;
    return (
      <section className="space-y-4" data-testid="receipt-review">
        <div className="space-y-3 rounded-2xl border bg-card p-4">
          <p className="text-sm">
            {read.store ? <strong>{read.store}</strong> : "Fiş"}: {rows.length} satır okundu, {matched} tanesi bir kalemle eşleşti. Eşleşmeyenler için kalem
            seçebilir ya da atlayabilirsiniz.
          </p>
          {read.note ? <p className="rounded-xl border border-warning/50 bg-warning/10 px-3 py-2 text-sm">{read.note}</p> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nereye koyuyorsunuz?" htmlFor="receipt-location">
              <NativeSelect
                id="receipt-location"
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                placeholder="Konum seçin (isteğe bağlı)"
                options={locations.map((l) => ({ value: l.id, label: l.name }))}
              />
            </Field>
            <Field label="Alış tarihi" htmlFor="receipt-date">
              <TextInput id="receipt-date" type="date" max={today} value={acquiredOn} onChange={(e) => setAcquiredOn(e.target.value || today)} />
            </Field>
          </div>
        </div>

        <ul className="space-y-2" aria-label="Fiş satırları">
          {rows.map((r) => (
            <li key={r.key} className={cn("space-y-2 rounded-2xl border bg-card p-3", !r.include && "opacity-70")} data-testid="receipt-row">
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-1 size-5 shrink-0 accent-primary"
                  checked={r.include}
                  disabled={!r.catalogItemId}
                  onChange={(e) => update(r.key, { include: e.target.checked })}
                  aria-label={`${r.label} stoğa eklensin`}
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{r.label}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {r.text}
                    {r.price !== null ? ` · ${formatNumber(r.price, 2)} ₺` : ""}
                  </span>
                </span>
              </label>
              <div className="grid grid-cols-[1fr_auto] gap-2 pl-8">
                <NativeSelect
                  aria-label={`${r.label}: kalem`}
                  value={r.catalogItemId}
                  onChange={(e) => update(r.key, { catalogItemId: e.target.value, include: !!e.target.value })}
                  placeholder="Kalem seçin"
                  options={options}
                  className="min-w-0"
                />
                <div className="flex items-center gap-1.5">
                  <TextInput
                    aria-label={`${r.label}: miktar`}
                    inputMode="decimal"
                    value={r.quantity}
                    onChange={(e) => update(r.key, { quantity: e.target.value })}
                    className="w-20 text-right tabular-nums"
                  />
                  <span className="w-10 text-sm text-muted-foreground">{r.unit}</span>
                </div>
              </div>
            </li>
          ))}
        </ul>

        {error ? (
          <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
            {error}
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground">
          Ürünler tarihsiz eklenir; son kullanma tarihlerini tur modunda girin. {remaining !== null ? `Bugün ${remaining} okuma hakkınız kaldı.` : ""}
        </p>
        <StickyActions>
          <Button variant="outline" className="h-12" onClick={reset} disabled={pending}>
            Vazgeç
          </Button>
          <Button className="h-12 flex-1" onClick={save} disabled={pending || chosen.length === 0} aria-busy={pending} data-testid="receipt-save">
            Stoğa ekle ({chosen.length})
          </Button>
        </StickyActions>
      </section>
    );
  }

  return (
    <section className="space-y-4" data-testid="receipt-pick">
      <div className="space-y-3 rounded-2xl border bg-card p-4">
        <p className="text-sm">
          Fişi düz bir yüzeye koyun ve iyi ışıkta, yazılar okunacak kadar yakından çekin. Uzun fişi üstten alta {RECEIPT_MAX_IMAGES} parçaya kadar
          çekebilirsiniz.
        </p>
        <div className="grid grid-cols-3 gap-2">
          {photos.map((p, i) => (
            <div key={p.id} className="relative aspect-[3/4] overflow-hidden rounded-xl border">
              {/* eslint-disable-next-line @next/next/no-img-element -- yerel önizleme (data: URL) */}
              <img src={p.thumb} alt={`Fiş fotoğrafı ${i + 1}`} className="size-full object-cover" />
              <button
                type="button"
                aria-label={`Fotoğraf ${i + 1}'i kaldır`}
                disabled={reading}
                onClick={() => setPhotos((ps) => ps.filter((x) => x.id !== p.id))}
                className="absolute top-1 right-1 flex size-9 items-center justify-center rounded-full bg-background/90 shadow"
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>
          ))}
        </div>
        {photos.length < RECEIPT_MAX_IMAGES ? (
          <div className="grid grid-cols-2 gap-2">
            <label
              className={cn(
                "flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed px-3 text-sm font-medium hover:bg-muted has-focus-visible:ring-2 has-focus-visible:ring-ring",
                (reading || preparing) && "pointer-events-none opacity-50",
              )}
            >
              {preparing ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Camera className="size-5" aria-hidden />}
              {photos.length ? "Devamını çek" : "Fotoğraf çek"}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                disabled={reading || preparing}
                onChange={(e) => {
                  void addPhotos(e.target.files);
                  e.target.value = "";
                }}
              />
            </label>
            <label
              className={cn(
                "flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed px-3 text-sm font-medium hover:bg-muted has-focus-visible:ring-2 has-focus-visible:ring-ring",
                (reading || preparing) && "pointer-events-none opacity-50",
              )}
            >
              <ImagePlus className="size-5" aria-hidden />
              Galeriden seç
              <input
                type="file"
                accept="image/*"
                multiple
                className="sr-only"
                data-testid="receipt-input"
                disabled={reading || preparing}
                onChange={(e) => {
                  void addPhotos(e.target.files);
                  e.target.value = "";
                }}
              />
            </label>
          </div>
        ) : null}
        {error ? (
          <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm" data-testid="receipt-error">
            {error}
          </p>
        ) : null}
        <Button className="h-12 w-full" disabled={photos.length === 0 || reading || preparing} aria-busy={reading} onClick={readPhotos} data-testid="receipt-read">
          {reading ? (
            <>
              <Loader2 className="animate-spin" aria-hidden /> Fiş okunuyor…
            </>
          ) : (
            "Fişi oku"
          )}
        </Button>
        <p className="text-xs text-muted-foreground">
          Fotoğraflar yalnızca okunmak için Anthropic&apos;e (Claude, ABD) gönderilir. Kiler fotoğrafları saklamaz; okunan satırlar siz “Stoğa ekle”ye
          basana kadar yalnızca bu ekranda durur. Her okuma, hanenin günlük fotoğraf okuma hakkından düşer.
        </p>
      </div>
    </section>
  );
}
