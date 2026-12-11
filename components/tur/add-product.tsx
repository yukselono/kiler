"use client";

/**
 * Turda yeni ürün ekleme (SPEC §5.5 adım 5; AC-TOUR-03):
 * barkod okut / elle yaz → önce cihazdaki ürünler (anında, çevrimdışı da), sonra sunucu
 * (hanenin ürünleri → önbellek → Open Food Facts) → katalog kalemiyle eşle → miktar ve tarih → kaydet.
 * Konum, turdaki konumdur. Bulunamayan barkodda elle giriş formu açılır.
 *
 * Fotoğrafla doldur (ANTHROPIC_API_KEY tanımlıysa, çevrimiçi): 1–3 fotoğraf → /api/urun-oku (Claude) →
 * ad, marka, paket, kalori, kalem ve son tarih forma yazılır; okunan barkod varsa önce olağan aramadan geçer
 * (hanede kayıtlıysa o ürün kullanılır). Kullanıcı kontrol edip kaydeder; hiçbir şey kendiliğinden kaydedilmez.
 *
 * Çevrimdışı: ürün (istemcide üretilen kimlikle) ve lot kuyruğa yazılır; ürün hemen cihazdaki ürün
 * tablosuna da girer, aynı barkod tekrar okutulunca çevrimdışıyken de tanınır.
 */
import { ArrowLeft, Barcode, Camera, Loader2, PackagePlus, Sparkles, X } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { MonthYearPicker } from "@/components/app/month-year-picker";
import { useOnline } from "@/components/app/offline-banner";
import type { LabelReading } from "@/lib/ai/label";
import { MAX_PHOTOS, type PreparedPhoto, preparePhoto, readProductPhotos } from "@/lib/ai/photo-client";
import { isValidGtinChecksum, normalizeEanInput } from "@/lib/barcode/ean";
import { PACK_UNITS } from "@/lib/barcode/units";
import type { BarcodeProduct } from "@/lib/barcode/types";
import { formatLotDate } from "@/lib/dates";
import { dateTypeLabel, formatNumber } from "@/lib/i18n/tr";
import { lookupBarcodeClient } from "@/lib/offline/barcode";
import { getOfflineDb, type OfflineCatalogItem, type OfflineLocation } from "@/lib/offline/db";
import { suggestCatalogItems } from "@/lib/offline/suggest";
import { type DatedType, defaultDateType, defaultLotUnit, roundQty, type TourLot } from "@/lib/offline/view";
import type { ProductCreatePayload } from "@/lib/sync/protocol";
import { cn } from "@/lib/utils";
import { CatalogSearch } from "./catalog-search";
import { DateTypeChips } from "./date-drawer";
import { Scanner } from "./scanner";
import type { TourActions } from "./use-tour-actions";

type Source = "local" | "cache" | "openfoodfacts" | "none" | "offline" | "nobarcode" | "photo";

interface Found {
  code: string | null;
  source: Source;
  product: BarcodeProduct | null;
  ms: number;
}

/** Fotoğraftan okunanlar: formun üstündeki not ve tarih türünün korunması için */
interface PhotoInfo {
  note: string | null;
  dateType: DatedType | null;
  hasDate: boolean;
  kcal: boolean;
  remaining: number;
}

const inputClass = "h-12 w-full rounded-xl border bg-background px-3 text-base";

function parseDecimal(s: string): number | null {
  const n = Number(s.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function AddProduct({
  householdId,
  aiLabel = false,
  start = "scan",
  location,
  catalog,
  lotsHere,
  today,
  actions,
  onClose,
}: {
  householdId: string;
  /** Fotoğraftan okuma açık mı (sunucuda ANTHROPIC_API_KEY) */
  aiLabel?: boolean;
  /** İlk adım: barkod okutma ya da (aiLabel açıksa) fotoğraf */
  start?: "scan" | "photo";
  location: OfflineLocation;
  catalog: readonly OfflineCatalogItem[];
  lotsHere: readonly TourLot[];
  today: string;
  actions: TourActions;
  onClose: () => void;
}) {
  const online = useOnline();
  const [step, setStep] = useState<"scan" | "photo" | "form">(start);
  const [manual, setManual] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [allowBadChecksum, setAllowBadChecksum] = useState(false);
  const [looking, setLooking] = useState(false);
  const [found, setFound] = useState<Found | null>(null);

  const [name, setName] = useState("");
  const [brand, setBrand] = useState("");
  const [packSize, setPackSize] = useState("");
  const [packUnit, setPackUnit] = useState("");
  const [kcal, setKcal] = useState("");
  const [itemId, setItemId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [dateType, setDateType] = useState<DatedType>("TETT");
  const [date, setDate] = useState<{ iso: string; precision: "day" | "month" | "year" } | null>(null);
  const [saving, setSaving] = useState(false);

  const [photos, setPhotos] = useState<PreparedPhoto[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [reading, setReading] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [photoInfo, setPhotoInfo] = useState<PhotoInfo | null>(null);

  const item = itemId ? (catalog.find((c) => c.id === itemId) ?? null) : null;
  const existing = found?.source === "local" ? found.product : null;
  const pack = existing
    ? { packSize: existing.packSize, packUnit: existing.packUnit }
    : { packSize: parseDecimal(packSize), packUnit: packUnit || null };
  const unitInfo = item ? defaultLotUnit(item, pack) : null;
  const suggestions = useMemo(
    () => (found?.product ? suggestCatalogItems(catalog, found.product) : name ? suggestCatalogItems(catalog, { name }) : []),
    [catalog, found, name],
  );
  const sameHere = existing?.productId ? lotsHere.filter((t) => t.lot.productId === existing.productId).length : 0;

  function chooseItem(c: OfflineCatalogItem) {
    setItemId(c.id);
    const info = defaultLotUnit(c, pack);
    setQuantity(info.initial);
    setDateType(photoInfo?.dateType ?? defaultDateType(null, c));
  }

  async function lookup(raw: string, fromCamera: boolean) {
    if (looking) return;
    const code = normalizeEanInput(raw);
    if (!code) {
      setCodeError("Barkod 8–14 haneli bir sayı olmalı.");
      return;
    }
    if (!fromCamera && !allowBadChecksum && !isValidGtinChecksum(code)) {
      setCodeError("Barkodun son hanesi tutmuyor; rakamları kontrol edin.");
      setAllowBadChecksum(true);
      return;
    }
    setCodeError(null);
    setLooking(true);
    const t0 = performance.now();
    const res = await lookupBarcodeClient(getOfflineDb(), householdId, code, { online: navigator.onLine });
    const ms = Math.round(performance.now() - t0);
    setLooking(false);
    const source: Source = "offline" in res && res.offline ? "offline" : res.source;
    const p = res.product;
    setFound({ code, source, product: p, ms });
    setName(p?.name ?? "");
    setBrand(p?.brand ?? "");
    setPackSize(p?.packSize ? String(p.packSize).replace(".", ",") : "");
    setPackUnit(p?.packUnit ?? "");
    setKcal(p?.kcalPerPack ? String(Math.round(p.kcalPerPack)) : "");
    const preset = p?.catalogItemId ? catalog.find((c) => c.id === p.catalogItemId) : null;
    if (preset) {
      setItemId(preset.id);
      const info = defaultLotUnit(preset, p);
      setQuantity(info.initial);
      setDateType(defaultDateType(null, preset));
    } else {
      setItemId(null);
    }
    setDate(null);
    setPhotoInfo(null);
    setStep("form");
  }

  function withoutBarcode() {
    setFound({ code: null, source: "nobarcode", product: null, ms: 0 });
    setName("");
    setBrand("");
    setPackSize("");
    setPackUnit("");
    setKcal("");
    setItemId(null);
    setDate(null);
    setPhotoInfo(null);
    setStep("form");
  }

  async function addPhotos(files: FileList | null) {
    const picked = Array.from(files ?? []).slice(0, MAX_PHOTOS - photos.length);
    if (picked.length === 0) return;
    setPhotoError(null);
    setPreparing(true);
    try {
      const ready = await Promise.all(picked.map((f) => preparePhoto(f)));
      setPhotos((prev) => [...prev, ...ready].slice(0, MAX_PHOTOS));
    } catch {
      setPhotoError("Fotoğraf açılamadı. Başka bir fotoğraf deneyin.");
    } finally {
      setPreparing(false);
    }
  }

  async function readPhotos() {
    if (reading || photos.length === 0) return;
    setPhotoError(null);
    setReading(true);
    const res = await readProductPhotos(
      photos.map((p) => p.blob),
      householdId,
    );
    if (!res.ok) {
      setReading(false);
      setPhotoError(res.error);
      return;
    }
    const r = res.reading;
    if (!r.isProduct) {
      setReading(false);
      setPhotoError("Fotoğraflarda bir ürün paketi seçilemedi. Paketin önünü yakından ve net çekin.");
      return;
    }
    let base: Found = { code: null, source: "photo", product: null, ms: 0 };
    if (r.barcode) {
      // Okunan barkod hanede kayıtlıysa o ürün kullanılır; değilse Open Food Facts bilgisi boşlukları doldurur.
      const hit = await lookupBarcodeClient(getOfflineDb(), householdId, r.barcode, { online: navigator.onLine });
      base = { code: r.barcode, source: hit.source === "local" ? "local" : "photo", product: hit.product, ms: 0 };
    }
    setReading(false);
    applyReading(base, r, res.remaining);
  }

  function applyReading(base: Found, r: LabelReading, remaining: number) {
    const p = base.product;
    const size = r.packSize ?? p?.packSize ?? null;
    const unit = (r.packSize !== null ? r.packUnit : p?.packUnit) ?? "";
    const kcalValue = r.kcalPerPack ?? p?.kcalPerPack ?? null;
    setFound(base);
    setName(r.name ?? p?.name ?? "");
    setBrand(r.brand ?? p?.brand ?? "");
    setPackSize(size ? String(size).replace(".", ",") : "");
    setPackUnit(unit);
    setKcal(kcalValue ? String(Math.round(kcalValue)) : "");
    const preset = catalog.find((c) => c.id === (p?.catalogItemId ?? r.catalogItemId)) ?? null;
    const readType = r.date?.type ?? null;
    if (preset) {
      setItemId(preset.id);
      const packForUnit = base.source === "local" && p ? p : { packSize: size, packUnit: unit || null };
      setQuantity(defaultLotUnit(preset, packForUnit).initial);
      setDateType(readType ?? defaultDateType(null, preset));
    } else {
      setItemId(null);
      if (readType) setDateType(readType);
    }
    setDate(r.date ? { iso: r.date.iso, precision: r.date.precision } : null);
    setPhotoInfo({ note: r.note, dateType: readType, hasDate: !!r.date, kcal: r.kcalPerPack !== null, remaining });
    setStep("form");
  }

  const needsName = !!found?.code && !existing;
  const canSave = !!item && !!unitInfo && quantity > 0 && (!needsName || name.trim().length > 0) && !saving;
  const tracksDate = !!item && item.dateTypeDefault !== "none";

  async function save() {
    if (!canSave || !item || !unitInfo || !found) return;
    setSaving(true);
    let product: { id?: string; create?: ProductCreatePayload } | undefined;
    if (existing?.productId) product = { id: existing.productId };
    else if (found.code || (found.source === "photo" && name.trim())) {
      const fromOff = found.source === "openfoodfacts" || found.source === "cache";
      product = {
        create: {
          catalogItemId: item.id,
          brand: brand.trim() || null,
          name: name.trim(),
          barcode: found.code,
          packSize: parseDecimal(packSize),
          packUnit: parseDecimal(packSize) && packUnit ? packUnit : null,
          imageUrl: fromOff ? (found.product?.imageUrl ?? null) : null,
          source: fromOff ? "openfoodfacts" : "manual",
          kcalPerPack: parseDecimal(kcal),
        },
      };
    }
    const lotId = await actions.addLot({
      product,
      lot: {
        catalogItemId: item.id,
        locationId: location.id,
        quantity: roundQty(quantity),
        unit: unitInfo.unit,
        dateType: tracksDate ? dateType : "none",
        expiresOn: tracksDate ? (date?.iso ?? null) : null,
        datePrecision: tracksDate && date ? date.precision : null,
        status: "active",
      },
    });
    setSaving(false);
    if (!lotId) return;
    const title = existing ? [existing.brand, existing.name].filter(Boolean).join(" ") : name.trim() || item.name;
    toast.success(`${title} eklendi: ${location.name}`);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-background" role="dialog" aria-modal="true" aria-label="Ürün ekle" data-testid="add-product">
      <header className="pt-safe-2 flex items-center gap-2 border-b px-2 pb-2">
        {step !== "scan" ? (
          <button type="button" onClick={() => setStep("scan")} aria-label="Geri" className="flex size-12 items-center justify-center rounded-xl hover:bg-muted">
            <ArrowLeft className="size-5" aria-hidden />
          </button>
        ) : (
          <span className="flex size-12 items-center justify-center">
            <PackagePlus className="size-5 text-primary" aria-hidden />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold">Ürün ekle</h2>
          <p className="truncate text-xs text-muted-foreground">{location.name}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Kapat" className="flex size-12 items-center justify-center rounded-xl hover:bg-muted">
          <X className="size-5" aria-hidden />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4">
        {step === "scan" ? (
          <div className="mx-auto max-w-md space-y-4">
            <Scanner
              kinds={["barcode"]}
              paused={looking}
              onDetected={(hit) => void lookup(hit.text, true)}
              hint="Barkodu çerçeveye getirin"
              fallback="Barkod numarasını aşağıya yazabilirsiniz."
            />
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                void lookup(manual, false);
              }}
            >
              <label htmlFor="ean-input" className="block text-sm font-medium">
                Ya da barkod numarasını yazın
              </label>
              <div className="flex gap-2">
                <input
                  id="ean-input"
                  data-testid="ean-input"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="8690000000000"
                  value={manual}
                  onChange={(e) => {
                    setManual(e.target.value);
                    setCodeError(null);
                    setAllowBadChecksum(false);
                  }}
                  className={cn(inputClass, "flex-1 tabular-nums tracking-wider")}
                />
                <button
                  type="submit"
                  disabled={looking || !manual.trim()}
                  data-testid="ean-submit"
                  className="flex min-h-12 min-w-20 items-center justify-center rounded-xl bg-primary px-4 font-semibold text-primary-foreground disabled:opacity-50"
                >
                  {looking ? <Loader2 className="size-5 animate-spin" aria-label="Aranıyor" /> : allowBadChecksum && codeError ? "Yine de ara" : "Ara"}
                </button>
              </div>
              {codeError ? (
                <p role="alert" className="text-sm text-destructive">
                  {codeError}
                </p>
              ) : null}
            </form>
            {aiLabel ? (
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    setPhotoError(null);
                    setStep("photo");
                  }}
                  disabled={!online}
                  data-testid="photo-fill"
                  className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-primary/40 bg-primary/5 text-sm font-medium hover:bg-primary/10 disabled:opacity-50"
                >
                  <Camera className="size-5 text-primary" aria-hidden />
                  Fotoğrafla doldur (etiketten oku)
                </button>
                {!online ? <p className="text-center text-xs text-muted-foreground">Fotoğraftan okuma için internet gerekir.</p> : null}
              </div>
            ) : null}
            <button
              type="button"
              onClick={withoutBarcode}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border bg-background text-sm font-medium hover:bg-muted"
            >
              <Barcode className="size-5 text-muted-foreground" aria-hidden />
              Barkodsuz ekle (katalogdan seç)
            </button>
          </div>
        ) : null}

        {step === "photo" ? (
          <div className="mx-auto max-w-md space-y-4" data-testid="photo-step">
            <p className="text-sm">
              Ürünün önünü ve son tarihin yazdığı yeri çekin. Barkod ve besin tablosu da görünürse onlar da dolar. En çok {MAX_PHOTOS} fotoğraf.
            </p>
            <div className="grid grid-cols-3 gap-2">
              {photos.map((p, i) => (
                <div key={p.id} className="relative aspect-square overflow-hidden rounded-xl border bg-muted">
                  {/* eslint-disable-next-line @next/next/no-img-element -- yerel önizleme (data: URL) */}
                  <img src={p.thumb} alt={`Fotoğraf ${i + 1}`} className="size-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setPhotos((prev) => prev.filter((x) => x.id !== p.id))}
                    disabled={reading}
                    aria-label={`Fotoğraf ${i + 1}: kaldır`}
                    className="absolute top-1 right-1 flex size-9 items-center justify-center rounded-full bg-background/90 shadow"
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                </div>
              ))}
              {photos.length < MAX_PHOTOS ? (
                <label
                  className={cn(
                    "flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed px-2 text-center text-sm text-muted-foreground hover:bg-muted has-focus-visible:ring-2 has-focus-visible:ring-ring",
                    (reading || preparing) && "pointer-events-none opacity-50",
                  )}
                >
                  {preparing ? <Loader2 className="size-6 animate-spin" aria-hidden /> : <Camera className="size-6" aria-hidden />}
                  {photos.length === 0 ? "Fotoğraf çek" : "Bir tane daha"}
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="sr-only"
                    data-testid="photo-input"
                    disabled={reading || preparing}
                    onChange={(e) => {
                      void addPhotos(e.target.files);
                      e.target.value = "";
                    }}
                  />
                </label>
              ) : null}
            </div>
            {photoError ? (
              <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm" data-testid="photo-error">
                {photoError}
              </p>
            ) : null}
            {reading ? (
              <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" aria-hidden />
                Etiket okunuyor; genelde birkaç saniye sürer.
              </p>
            ) : null}
            <p className="text-xs text-muted-foreground">
              Fotoğraflar yalnızca okunmak için Anthropic&apos;e (Claude, ABD) gönderilir. Kiler fotoğrafları saklamaz; okunan bilgiler siz kaydedene
              kadar yalnızca bu formda durur.
            </p>
          </div>
        ) : null}

        {step === "form" && found ? (
          <div className="mx-auto max-w-md space-y-5 pb-28">
            {photoInfo ? <PhotoNote info={photoInfo} /> : null}
            {found.source !== "photo" ? <SourceNote found={found} online={online} /> : null}

            {existing ? (
              <div className="rounded-2xl border bg-card p-4" data-testid="known-product">
                <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Kayıtlı ürün</p>
                <p className="mt-1 text-lg font-semibold" data-testid="product-name">
                  {[existing.brand, existing.name].filter(Boolean).join(" ")}
                </p>
                {existing.packSize && existing.packUnit ? (
                  <p className="text-sm text-muted-foreground">
                    {formatNumber(existing.packSize, 2)} {existing.packUnit}
                  </p>
                ) : null}
                {sameHere > 0 ? (
                  <p className="mt-2 text-sm text-muted-foreground">Bu üründen burada zaten {sameHere} lot var; farklı tarihliyse yeni lot olarak ekleyin.</p>
                ) : null}
              </div>
            ) : found.code || found.source === "photo" ? (
              <fieldset className="space-y-3" data-testid="product-form">
                <legend className="mb-1 text-sm font-semibold">Ürün bilgileri</legend>
                {found.product?.imageUrl && online ? (
                  // eslint-disable-next-line @next/next/no-img-element -- Open Food Facts görseli (yalnızca önizleme)
                  <img src={found.product.imageUrl} alt="" referrerPolicy="no-referrer" className="h-24 w-24 rounded-xl border object-contain" />
                ) : null}
                <label className="block text-sm">
                  <span className="mb-1 block font-medium">Ad</span>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    data-testid="product-name-input"
                    placeholder="Ör. Ton balığı"
                    className={inputClass}
                    maxLength={120}
                  />
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block font-medium">Marka (isteğe bağlı)</span>
                  <input value={brand} onChange={(e) => setBrand(e.target.value)} className={inputClass} maxLength={80} />
                </label>
                <div className="flex gap-2">
                  <label className="block flex-1 text-sm">
                    <span className="mb-1 block font-medium">Paket boyutu</span>
                    <input value={packSize} onChange={(e) => setPackSize(e.target.value)} inputMode="decimal" placeholder="500" className={inputClass} />
                  </label>
                  <label className="block w-32 text-sm">
                    <span className="mb-1 block font-medium">Birim</span>
                    <select value={packUnit} onChange={(e) => setPackUnit(e.target.value)} className={inputClass}>
                      <option value="">—</option>
                      {Array.from(new Set([...PACK_UNITS, ...(packUnit ? [packUnit] : [])])).map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="block text-sm">
                  <span className="mb-1 block font-medium">Paket kalorisi (kcal, isteğe bağlı)</span>
                  <input
                    value={kcal}
                    onChange={(e) => setKcal(e.target.value.replace(/[^\d.,]/g, ""))}
                    inputMode="decimal"
                    placeholder="Ör. 1400"
                    data-testid="product-kcal-input"
                    aria-describedby="product-kcal-hint"
                    className={inputClass}
                  />
                  <span id="product-kcal-hint" className="mt-1 block text-xs text-muted-foreground">
                    {photoInfo?.kcal
                      ? "Fotoğraftaki besin tablosundan hesaplandı (100 g kalorisi × paket). Etiketle karşılaştırın."
                      : found.product?.kcalPerPack
                      ? "Open Food Facts besin değerinden hesaplandı (100 g kalorisi × paket). Etiketle karşılaştırın."
                      : "Yiyeceklerde etiketteki 100 g kalorisi × paket gramı ÷ 100. Kalori hedefi paket sayısına çevrilirken kullanılır."}
                  </span>
                </label>
                {found.code ? <p className="text-xs text-muted-foreground">Barkod: {found.code}</p> : null}
              </fieldset>
            ) : null}

            <section className="space-y-2">
              <h3 className="text-sm font-semibold">Hangi kalem?</h3>
              {item ? (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-primary bg-primary/10 px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium" data-testid="chosen-item">
                      {item.name}
                    </p>
                    <p className="text-xs text-muted-foreground">{item.category}</p>
                  </div>
                  <button type="button" onClick={() => setItemId(null)} className="min-h-11 shrink-0 rounded-lg px-3 text-sm text-primary hover:bg-muted">
                    Değiştir
                  </button>
                </div>
              ) : (
                <CatalogSearch catalog={catalog} suggestions={suggestions} value={itemId} onChange={chooseItem} />
              )}
            </section>

            {item && unitInfo ? (
              <section className="space-y-2">
                <h3 className="text-sm font-semibold">Miktar</h3>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Azalt"
                    onClick={() => setQuantity((q) => Math.max(unitInfo.step, roundQty(q - unitInfo.step)))}
                    className="flex size-12 items-center justify-center rounded-xl border bg-background text-xl"
                  >
                    −
                  </button>
                  <output className="min-w-24 text-center text-xl font-semibold tabular-nums" data-testid="add-qty">
                    {formatNumber(quantity, 2)} <span className="text-sm font-normal text-muted-foreground">{unitInfo.unit}</span>
                  </output>
                  <button
                    type="button"
                    aria-label="Artır"
                    onClick={() => setQuantity((q) => roundQty(q + unitInfo.step))}
                    className="flex size-12 items-center justify-center rounded-xl border bg-background text-xl"
                  >
                    +
                  </button>
                </div>
                {unitInfo.step > 1 ? (
                  <p className="text-xs text-muted-foreground">
                    Her dokunuş bir paket: {formatNumber(unitInfo.step, 2)} {unitInfo.unit}
                  </p>
                ) : null}
              </section>
            ) : null}

            {item && tracksDate ? (
              <section className="space-y-3">
                <h3 className="text-sm font-semibold">
                  Son tarih{" "}
                  {date ? (
                    <span className="font-normal text-muted-foreground" data-testid="add-date">
                      · {dateTypeLabel[dateType]} {formatLotDate(date.iso, date.precision)}
                    </span>
                  ) : (
                    <span className="font-normal text-muted-foreground">(isteğe bağlı)</span>
                  )}
                </h3>
                <DateTypeChips value={dateType} onChange={setDateType} />
                <MonthYearPicker key={itemId} value={date} today={today} onSelect={setDate} />
                {date ? (
                  <button type="button" onClick={() => setDate(null)} className="min-h-11 rounded-lg px-3 text-sm text-muted-foreground hover:bg-muted">
                    Tarihi temizle
                  </button>
                ) : null}
              </section>
            ) : null}
          </div>
        ) : null}
      </div>

      {step === "photo" ? (
        <footer className="pb-safe border-t bg-background/95 px-4 py-3 backdrop-blur">
          <button
            type="button"
            onClick={() => void readPhotos()}
            disabled={photos.length === 0 || reading || preparing || !online}
            data-testid="photo-read"
            className="mx-auto flex min-h-12 w-full max-w-md items-center justify-center gap-2 rounded-xl bg-primary text-base font-semibold text-primary-foreground disabled:opacity-50"
          >
            {reading ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Sparkles className="size-5" aria-hidden />}
            {reading ? "Okunuyor…" : photos.length === 0 ? "Önce fotoğraf çekin" : "Fotoğraflardan oku"}
          </button>
        </footer>
      ) : null}

      {step === "form" ? (
        <footer className="pb-safe border-t bg-background/95 px-4 py-3 backdrop-blur">
          <button
            type="button"
            onClick={() => void save()}
            disabled={!canSave}
            data-testid="add-save"
            className="mx-auto flex min-h-12 w-full max-w-md items-center justify-center gap-2 rounded-xl bg-primary text-base font-semibold text-primary-foreground disabled:opacity-50"
          >
            {saving ? <Loader2 className="size-5 animate-spin" aria-hidden /> : null}
            {!item ? "Önce bir kalem seçin" : needsName && !name.trim() ? "Ürün adını yazın" : "Kaydet"}
          </button>
        </footer>
      ) : null}
    </div>
  );
}

function SourceNote({ found, online }: { found: Found; online: boolean }) {
  const text: Record<Source, string> = {
    local: "Bu barkod daha önce eklenmiş; bilgiler cihazdan geldi.",
    cache: "Ürün bilgisi önbellekten dolduruldu (Open Food Facts). Kontrol edip düzeltebilirsiniz.",
    openfoodfacts: "Ürün bilgisi Open Food Facts'ten dolduruldu. Kontrol edip düzeltebilirsiniz.",
    none: "Bu barkod bulunamadı. Ürün bilgilerini elle girin.",
    offline: online
      ? "Ürün bilgisi şu an aranamadı. Bilgileri elle girin; kayıt yine de yapılır."
      : "Çevrimdışısınız: ürün bilgisi aranamadı. Bilgileri elle girin; bağlantı gelince eşitlenir.",
    nobarcode: "Barkodsuz ekleme: yalnızca kalem, miktar ve tarih kaydedilir.",
    photo: "Bilgiler fotoğraftan okundu.",
  };
  return (
    <p
      className={cn(
        "rounded-xl border px-3 py-2 text-sm",
        found.source === "none" || found.source === "offline" ? "border-warning/50 bg-warning/10" : "bg-muted/50",
      )}
      data-testid="lookup-source"
      data-source={found.source}
      data-ms={found.ms}
    >
      {text[found.source]}
    </p>
  );
}

function PhotoNote({ info }: { info: PhotoInfo }) {
  return (
    <div className="space-y-1 rounded-xl border border-primary/40 bg-primary/5 px-3 py-2 text-sm" data-testid="photo-note" role="status">
      <p className="flex items-center gap-1.5 font-medium">
        <Sparkles className="size-4 text-primary" aria-hidden />
        Fotoğraftan okundu: kaydetmeden önce kontrol edin, özellikle son tarihi.
      </p>
      {!info.hasDate ? <p className="text-muted-foreground">Son tarih okunamadı; aşağıdan seçebilirsiniz.</p> : null}
      {info.note ? <p className="text-muted-foreground">{info.note}</p> : null}
      <p className="text-xs text-muted-foreground">Bu hanenin bugün kalan okuma hakkı: {info.remaining}</p>
    </div>
  );
}
