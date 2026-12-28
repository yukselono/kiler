"use client";

/**
 * Fişten toplu ekleme (SPEC §5.15): fotoğraf(lar) ya da PDF fatura → okuma (/api/fis-oku) → satırları gözden geçirme → stoğa ekleme.
 * Bütün satırlar seçili gelir: kalemle eşleşmeyenler için AI'ın seçtiği kategoride yeni kalem açılır. Hiçbir şey
 * "Stoğa ekle"ye basılmadan yazılmaz.
 */
import { Camera, CheckCircle2, ExternalLink, FileText, ImagePlus, Loader2, Search, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { addReceiptAction } from "@/app/(app)/envanter/actions";
import { Field, NativeSelect, StickyActions, TextInput } from "@/components/app/form";
import { showSettledToast } from "@/components/app/settled-toast";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { lookupReceiptProducts, type PreparedPhoto, preparePhoto, readReceiptFiles } from "@/lib/ai/photo-client";
import { formatNumber } from "@/lib/i18n/tr";
import {
  RECEIPT_CATEGORIES,
  RECEIPT_MAX_EDGE,
  RECEIPT_MAX_IMAGES,
  RECEIPT_MAX_PDF_BYTES,
  type ReceiptCategory,
  type ReceiptLine,
  type ReceiptReading,
  type ReceiptSource,
  receiptLineQuantity,
} from "@/lib/receipt/lines";
import {
  ANY_MARKET,
  applyCandidate,
  candidateSize,
  candidateTitle,
  detectMarket,
  fitsPrintedSize,
  LOOKUP_MAX_LINES,
  type LookupCandidate,
  lookupQuestion,
  type MarketId,
  MARKETS,
  questionKey,
  type RowProduct,
} from "@/lib/receipt/lookup";
import { productTitle } from "@/lib/inventory/title";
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
  /** Yeni kalem açılırsa adı */
  name: string;
  /** Katalog kalemi kimliği ya da `yeni:<kategori>` */
  item: string;
  quantity: string;
  unit: string;
  price: number | null;
  line: ReceiptLine;
  /** Marketin sitesinde bulunanlar; null: henüz aranmadı */
  candidates: LookupCandidate[] | null;
  /** Seçili aday; -1: fişteki gibi */
  pick: number;
  sure: boolean;
  product: RowProduct | null;
}

const MARKET_OPTIONS = [...MARKETS.map((m) => ({ value: m.id as string, label: m.name })), { value: ANY_MARKET, label: "Başka market (bütün internette ara)" }];

const qtyText = (n: number) => String(n).replace(".", ",");

/** Satırı seçilen adaya göre doldurur; -1 fişteki haline döndürür. */
function pickCandidate(r: Row, pick: number): Row {
  const c = pick < 0 ? null : (r.candidates?.[pick] ?? null);
  if (!c) {
    const q = receiptLineQuantity(r.line);
    return { ...r, pick: -1, product: null, quantity: qtyText(q.quantity), unit: q.unit, label: receiptLabel(r.line) };
  }
  const a = applyCandidate(r.line, c);
  return { ...r, pick, product: a.product, quantity: qtyText(a.quantity), unit: a.unit, label: candidateTitle(c) };
}

const receiptLabel = (l: ReceiptLine) => productTitle(l) || l.text;

const NEW = "yeni:";
const NEW_OPTIONS = RECEIPT_CATEGORIES.map((c) => ({ value: `${NEW}${c}`, label: `Yeni kalem · ${c}` }));

type Phase = "pick" | "review" | "saved";

const fileSize = (bytes: number) => (bytes >= 1_000_000 ? `${formatNumber(bytes / 1_000_000, 1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`);

const parseQty = (s: string) => {
  const n = Number(s.replace(",", ".").trim());
  return Number.isFinite(n) && n > 0 ? n : null;
};

function toRows(reading: ReceiptReading): Row[] {
  return reading.lines.map((l, i) => {
    const q = receiptLineQuantity(l);
    return {
      key: String(i),
      include: true,
      text: l.text,
      label: receiptLabel(l),
      name: l.name || l.text,
      item: l.catalogItemId ?? `${NEW}${l.category}`,
      quantity: qtyText(q.quantity),
      unit: q.unit,
      price: l.totalPrice,
      line: l,
      candidates: null,
      pick: -1,
      sure: false,
      product: null,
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
  const [pdf, setPdf] = useState<File | null>(null);
  const [source, setSource] = useState<ReceiptSource>("fis");
  const [preparing, setPreparing] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [read, setRead] = useState<ReceiptReading | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [locationId, setLocationId] = useState(locations.length === 1 ? locations[0].id : "");
  const [acquiredOn, setAcquiredOn] = useState(today);
  const [saved, setSaved] = useState<{ created: number; listed: number } | null>(null);
  const [market, setMarket] = useState<MarketId>(ANY_MARKET);
  const [searching, setSearching] = useState(false);
  const [searchNote, setSearchNote] = useState<string | null>(null);
  /** Başka fişe geçilince eski aramanın yanıtı yok sayılır */
  const searchId = useRef(0);
  const { pending, run } = useAction();

  const options = useMemo(
    () => [...NEW_OPTIONS, ...[...catalog].sort((a, b) => a.name.localeCompare(b.name, "tr")).map((c) => ({ value: c.id, label: `${c.name} (${c.category})` }))],
    [catalog],
  );
  const chosen = rows.filter((r) => r.include);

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

  const addPdf = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (file.size > RECEIPT_MAX_PDF_BYTES) {
      setError(`Bu PDF ${fileSize(file.size)}: en fazla 4 MB olabilir.`);
      return;
    }
    // Bazı telefonlar dosya türünü boş verir: uzantıya değil içeriğe bakılır
    const head = await file
      .slice(0, 1024)
      .text()
      .catch(() => null);
    if (head === null) setError("PDF açılamadı. Dosyayı cihazınıza indirip yeniden seçin.");
    else if (!head.includes("%PDF-")) setError("Bu dosya bir PDF değil. Faturanın PDF halini seçin.");
    else setPdf(file);
  };

  const readFiles = async () => {
    setError(null);
    setReading(true);
    const res = await readReceiptFiles(pdf ? { pdf } : { photos: photos.map((p) => p.blob) }, householdId);
    setReading(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setRemaining(res.remaining);
    if (!res.reading.isReceipt || res.reading.lines.length === 0) {
      setError(
        pdf
          ? "Bu PDF'te ürün satırı bulunamadı. Market ya da alışveriş sitesinin ürünleri listeleyen faturasını seçin."
          : "Fotoğrafta okunabilir bir fiş görünmüyor. Fişi düz bir yüzeyde, iyi ışıkta ve yakından çekin.",
      );
      return;
    }
    setSource(pdf ? "fatura" : "fis");
    setRead(res.reading);
    setRows(toRows(res.reading));
    setMarket(detectMarket(res.reading.store));
    if (res.reading.purchasedOn) setAcquiredOn(res.reading.purchasedOn);
    setPhase("review");
  };

  const update = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  /** Kullanıcı karar verince uyarı kalkar */
  const choose = (key: string, pick: number) => setRows((rs) => rs.map((r) => (r.key === key ? { ...pickCandidate(r, pick), sure: true } : r)));

  const search = async () => {
    // Seçili ve henüz bulunamamış satırlar; aynı ürün bir kez sorulur
    const wanted = new Map<string, Row[]>();
    for (const r of rows) {
      if (!r.include || r.candidates?.length) continue;
      const key = questionKey(lookupQuestion(r.line));
      wanted.set(key, [...(wanted.get(key) ?? []), r]);
    }
    const asked = [...wanted].slice(0, LOOKUP_MAX_LINES);
    if (!asked.length) return;
    const id = ++searchId.current;
    setSearching(true);
    setSearchNote(null);
    const res = await lookupReceiptProducts({ market, store: read?.store ?? null, lines: asked.map(([, rs]) => lookupQuestion(rs[0].line)) }, householdId);
    if (id !== searchId.current) return;
    setSearching(false);
    if (!res.ok) {
      setSearchNote(res.error);
      return;
    }
    setRemaining((n) => (n === null ? n : Math.max(0, n - 1)));
    const byKey = new Map(asked.map(([key], i) => [key, res.results[i]]));
    const fitting = (r: Row) => (byKey.get(questionKey(lookupQuestion(r.line)))?.candidates ?? []).filter((c) => fitsPrintedSize(c, r.line));
    const found = asked.filter(([, rs]) => fitting(rs[0]).length).length;
    setRows((rs) =>
      rs.map((r) => {
        const hit = byKey.get(questionKey(lookupQuestion(r.line)));
        if (!hit || r.candidates?.length) return r;
        const candidates = fitting(r);
        const next = { ...r, candidates, sure: hit.sure && candidates[0] === hit.candidates[0] };
        // Arama sürerken elle düzeltilen miktar korunur
        const untouched = r.quantity === qtyText(receiptLineQuantity(r.line).quantity);
        return candidates.length && untouched ? pickCandidate(next, 0) : next;
      }),
    );
    const left = wanted.size - asked.length;
    setSearchNote(
      [
        `${asked.length} farklı üründen ${found} tanesi bulundu.`,
        found < asked.length ? "Bulunamayanları başka bir markette ya da bütün internette arayabilirsiniz." : null,
        left > 0 ? `${left} ürün daha var: yeniden arayın.` : null,
      ]
        .filter(Boolean)
        .join(" "),
    );
  };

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
          source,
          store: read?.store ?? null,
          rows: chosen.map((r) => ({ ...(r.item.startsWith(NEW) ? { newItem: { name: r.name, category: r.item.slice(NEW.length) as ReceiptCategory } } : { catalogItemId: r.item }), quantity: parseQty(r.quantity)!, unit: r.unit, price: r.price, text: r.text, product: r.product })),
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
    searchId.current++;
    setSearching(false);
    setSearchNote(null);
    setPhotos([]);
    setPdf(null);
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
          <p className="text-sm">{source === "fatura" ? "Faturada" : "Fişte"} son kullanma tarihi yok: tarihleri tur modunda, rafın önünde girin.</p>
        </div>
        <div className="grid gap-2">
          <Button asChild className="h-12">
            <Link href={locationId ? `/tur/${locationId}` : "/tur"}>Tarihleri tur modunda gir</Link>
          </Button>
          <Button asChild variant="outline" className="h-12">
            <Link href="/envanter">Envantere git</Link>
          </Button>
          <Button variant="ghost" className="h-12" onClick={reset}>
            Yeni fiş ya da fatura oku
          </Button>
        </div>
      </section>
    );
  }

  if (phase === "review" && read) {
    const matched = rows.filter((r) => !r.item.startsWith(NEW)).length;
    return (
      <section className="space-y-4" data-testid="receipt-review">
        <div className="space-y-3 rounded-2xl border bg-card p-4">
          <p className="text-sm">
            {read.store ? <strong>{read.store}</strong> : source === "fatura" ? "Fatura" : "Fiş"}: {rows.length} satır okundu, {matched} tanesi bir kalemle eşleşti.
            {matched < rows.length ? " Kalanlar için seçilen kategoride yeni kalem açılır." : ""} İstemediğiniz satırın işaretini kaldırın. Aynı ürünün satırları stokta tek kayıt olur.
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

        <div className="space-y-3 rounded-2xl border bg-card p-4" data-testid="receipt-lookup">
          <div className="space-y-1">
            <h2 className="font-semibold">Ürünlerin tam halini bul</h2>
            <p className="text-sm text-muted-foreground">Kısa adlar marketin sitesinde aranır; paketteki adet, gram ve kalori dolar.</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
            <Field label="Market" htmlFor="receipt-market">
              <NativeSelect id="receipt-market" value={market} disabled={searching} onChange={(e) => setMarket(e.target.value as MarketId)} options={MARKET_OPTIONS} />
            </Field>
            <Button
              variant="outline"
              className="h-12"
              onClick={() => void search()}
              disabled={searching || pending || !rows.some((r) => r.include && !r.candidates?.length)}
              aria-busy={searching}
              data-testid="receipt-search"
            >
              {searching ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Search className="size-5" aria-hidden />}
              {searching ? "Aranıyor…" : rows.some((r) => r.candidates) ? "Bulunamayanları ara" : "Ürünleri ara"}
            </Button>
          </div>
          <p className="text-sm empty:hidden" role="status">
            {searching ? "Bir iki dakika sürebilir. Bu sayfada kalın." : searchNote}
          </p>
        </div>

        <ul className="space-y-2" aria-label={source === "fatura" ? "Fatura satırları" : "Fiş satırları"}>
          {rows.map((r) => (
            <li key={r.key} className={cn("space-y-2 rounded-2xl border bg-card p-3", !r.include && "opacity-70")} data-testid="receipt-row">
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-1 size-5 shrink-0 accent-primary"
                  checked={r.include}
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
              {r.candidates?.length ? (
                <div className="space-y-1.5 pl-8" data-testid="receipt-found">
                  {!r.sure ? (
                    <p className="rounded-xl border border-warning/50 bg-warning/10 px-3 py-2 text-sm">
                      {r.candidates.length > 1 ? "Kesin değil. Aldığınız çeşidi seçin." : "Kesin değil. Ürün sayfasından kontrol edin."}
                    </p>
                  ) : null}
                  {r.candidates.length > 1 ? (
                    <NativeSelect
                      aria-label={`${r.text}: marketteki ürün`}
                      value={String(r.pick)}
                      onChange={(e) => choose(r.key, Number(e.target.value))}
                      options={[
                        ...r.candidates.map((c, i) => ({ value: String(i), label: `${candidateSize(c)} · ${c.name}${c.price !== null ? ` · ${formatNumber(c.price, 2)} ₺` : ""}` })),
                        { value: "-1", label: "Hiçbiri, fişteki gibi kalsın" },
                      ]}
                    />
                  ) : null}
                  {r.pick >= 0 ? (
                    <div className="flex flex-wrap items-center gap-x-4 text-sm">
                      <span className="w-full tabular-nums sm:w-auto">
                        <strong className="font-semibold">{candidateSize(r.candidates[r.pick])}</strong>
                        {r.product?.kcalPerPack ? ` · ${r.unit} başına ${formatNumber(r.product.kcalPerPack, 0)} kcal` : ""}
                      </span>
                      <a
                        href={r.candidates[r.pick].url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-11 items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
                      >
                        Ürün sayfası <ExternalLink className="size-4" aria-hidden />
                        <span className="sr-only">({r.label}, yeni sekme)</span>
                      </a>
                      {r.candidates.length === 1 ? (
                        <button type="button" className="min-h-11 text-muted-foreground underline underline-offset-4 hover:text-foreground" onClick={() => choose(r.key, -1)}>
                          Bu değil<span className="sr-only">: {r.label}</span>
                        </button>
                      ) : null}
                    </div>
                  ) : r.candidates.length === 1 ? (
                    <button type="button" className="min-h-11 text-left text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground" onClick={() => choose(r.key, 0)}>
                      Bulunan ürünü kullan: {candidateTitle(r.candidates[0])}, {candidateSize(r.candidates[0])}
                    </button>
                  ) : null}
                </div>
              ) : r.candidates ? (
                <p className="pl-8 text-sm text-muted-foreground">
                  Bu markette bulunamadı; fişteki gibi eklenecek. Ekledikten sonra ürünü açıp sayfasının bağlantısını yapıştırabilirsiniz.
                </p>
              ) : r.line.unclear ? (
                <p className="ml-8 rounded-xl border border-warning/50 bg-warning/10 px-3 py-2 text-sm">
                  Belgede ne olduğu yazmıyor. “Ürünleri ara”ya basın ya da ekledikten sonra ürünü açıp sayfasının bağlantısını yapıştırın.
                </p>
              ) : null}
              <div className="grid grid-cols-[1fr_auto] gap-2 pl-8">
                <NativeSelect
                  aria-label={`${r.label}: kalem`}
                  value={r.item}
                  onChange={(e) => update(r.key, { item: e.target.value, include: true })}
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
          çekebilirsiniz. İnternetten aldıysanız faturanın PDF&apos;ini seçin (en fazla 4 MB).
        </p>
        {photos.length ? (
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
        ) : null}
        {!pdf && photos.length < RECEIPT_MAX_IMAGES ? (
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
        {pdf ? (
          <div className="flex min-h-14 items-center gap-3 rounded-xl border pl-3" data-testid="receipt-pdf">
            <FileText className="size-5 shrink-0 text-primary" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{pdf.name}</span>
              <span className="block text-xs text-muted-foreground">PDF · {fileSize(pdf.size)}</span>
            </span>
            <button
              type="button"
              aria-label="PDF'i kaldır"
              disabled={reading}
              onClick={() => {
                setPdf(null);
                setError(null);
              }}
              className="flex size-12 shrink-0 items-center justify-center rounded-xl hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              <X className="size-5" aria-hidden />
            </button>
          </div>
        ) : photos.length === 0 ? (
          <label
            className={cn(
              "flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed px-3 text-sm font-medium hover:bg-muted has-focus-visible:ring-2 has-focus-visible:ring-ring",
              preparing && "pointer-events-none opacity-50",
            )}
          >
            <FileText className="size-5" aria-hidden />
            PDF fatura seç
            <input
              type="file"
              accept="application/pdf,.pdf"
              className="sr-only"
              data-testid="receipt-pdf-input"
              disabled={preparing}
              onChange={(e) => {
                void addPdf(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        ) : null}
        {error ? (
          <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm" data-testid="receipt-error">
            {error}
          </p>
        ) : null}
        <Button className="h-12 w-full" disabled={(photos.length === 0 && !pdf) || reading || preparing} aria-busy={reading} onClick={readFiles} data-testid="receipt-read">
          {reading ? (
            <>
              <Loader2 className="animate-spin" aria-hidden /> {pdf ? "Fatura okunuyor…" : "Fiş okunuyor…"}
            </>
          ) : pdf ? (
            "Faturayı oku"
          ) : (
            "Fişi oku"
          )}
        </Button>
        <p className="text-xs text-muted-foreground">
          Fotoğraf ya da PDF yalnızca okunmak için Anthropic&apos;e (Claude, ABD) gönderilir. Faturada yazan ad, adres ve T.C. kimlik no gibi bilgiler de
          dosyayla birlikte gider; Kiler bunları almaz, dosyayı saklamaz. Okunan satırlar siz “Stoğa ekle”ye basana kadar yalnızca bu ekranda durur. Her
          okuma, hanenin günlük okuma hakkından düşer.
        </p>
      </div>
    </section>
  );
}
