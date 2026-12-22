"use client";

import { AlertTriangle, CheckCircle2, FileSpreadsheet, Loader2, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatLotDate } from "@/lib/dates";
import { dateTypeHelp, dateTypeLabel, formatMoney, formatNumber, lotStatusLabel, orderStatusLabel, priorityLabel } from "@/lib/i18n/tr";
import type { ImportPlan, ImportReport, PlannedLot, PlannedRow, RowOverride } from "@/lib/import/types";
import { SectionTitle, settingsCard } from "@/components/settings/settings-header";
import { cn } from "@/lib/utils";

export interface ImportPlanOption {
  id: string;
  name: string;
}

export interface ImportLocationOption {
  id: string;
  name: string;
}

interface FileInfo {
  name: string;
  format: "xlsx" | "csv";
  listSheet: string | null;
  ordersSheet: string | null;
  lotsSheet?: string | null;
}

type Filter = "all" | "create" | "skip" | "warn";

const selectClass = "h-12 w-full rounded-lg border bg-background px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function ImportWizard({
  plans,
  locations,
  defaultPlanId,
}: {
  plans: ImportPlanOption[];
  locations: ImportLocationOption[];
  defaultPlanId: string | null;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [foodDateType, setFoodDateType] = useState<"TETT" | "STT">("TETT");
  const [planId, setPlanId] = useState(defaultPlanId ?? plans[0]?.id ?? "");
  const [locationId, setLocationId] = useState("");
  const [overrides, setOverrides] = useState<Record<number, RowOverride>>({});
  const [preview, setPreview] = useState<{ file: FileInfo; plan: ImportPlan } | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [busy, setBusy] = useState<"preview" | "apply" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");

  async function send(dryRun: boolean, opts: { overrides?: Record<number, RowOverride>; dateType?: "TETT" | "STT" } = {}) {
    if (!file) return;
    setBusy(dryRun ? "preview" : "apply");
    setError(null);
    const body = new FormData();
    body.set("file", file);
    body.set("dryRun", dryRun ? "1" : "0");
    body.set("options", JSON.stringify({ foodDateType: opts.dateType ?? foodDateType, overrides: opts.overrides ?? overrides }));
    body.set("planId", planId);
    body.set("locationId", locationId);
    try {
      const res = await fetch("/api/import", { method: "POST", body });
      const json = await res.json().catch(() => ({ error: "Sunucudan beklenmeyen yanıt." }));
      if (!res.ok) {
        setError(json.error ?? "İçe aktarma başarısız.");
        return;
      }
      if (dryRun) {
        setPreview({ file: json.file, plan: json.plan });
      } else {
        setReport(json.report);
        setPreview(null);
        toast.success("İçe aktarma tamamlandı.");
        router.refresh();
      }
    } catch {
      setError("Bağlantı hatası. İnternet bağlantınızı kontrol edip tekrar deneyin.");
    } finally {
      setBusy(null);
    }
  }

  function reset() {
    setFile(null);
    setPreview(null);
    setReport(null);
    setOverrides({});
    setError(null);
    setFilter("all");
    if (inputRef.current) inputRef.current.value = "";
  }

  function changeOverride(row: PlannedRow, value: string) {
    const next = { ...overrides };
    if (value === "") delete next[row.rowNumber];
    else if (value === "skip" || value === "create") next[row.rowNumber] = { action: value };
    else if (value.startsWith("slug:")) next[row.rowNumber] = { catalogSlug: value.slice(5) };
    setOverrides(next);
    void send(true, { overrides: next });
  }

  if (report) return <ReportView report={report} planId={planId} onReset={reset} />;

  // Geniş ekranda form sağ sütunda kalır; önizleme ve sonuç bütün genişliğe yayılır (settingsColumns ızgarası).
  return (
    <div className="space-y-4 lg:contents">
      <section aria-labelledby="import-file-heading" className="min-w-0">
        <SectionTitle id="import-file-heading">Tablodan içe aktar</SectionTitle>
        <div className={cn(settingsCard, "space-y-4")}>
          <p className="text-sm text-muted-foreground">
            Google Sheets&apos;te <strong>Dosya → İndir → Microsoft Excel (.xlsx)</strong> ile indirin. &quot;Liste&quot; sayfasındaki her satır bir katalog
            kalemine eşlenir ya da yeni kalem olur; &quot;Siparişler&quot; sayfası varsa siparişler, Kiler&apos;den dışa aktarılan dosyadaki &quot;Lotlar&quot; sayfası varsa lotlar
            da (konum, tarih ve durumuyla) alınır. Önce önizleme gösterilir, onaylamadan
            hiçbir şey kaydedilmez.
          </p>

          <div className="space-y-2">
            <p className="text-sm font-medium">Dosya (.xlsx ya da .csv)</p>
            <div className="flex items-center gap-3">
              <input
                ref={inputRef}
                id="import-file"
                type="file"
                accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                className="peer sr-only"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setPreview(null);
                  setOverrides({});
                  setError(null);
                }}
                data-testid="import-file"
              />
              <label
                htmlFor="import-file"
                className="inline-flex h-12 shrink-0 cursor-pointer items-center gap-2 rounded-lg border bg-secondary px-4 font-medium text-secondary-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring"
              >
                <FileSpreadsheet className="size-4" aria-hidden /> {file ? "Değiştir" : "Dosya seç"}
              </label>
              <span className="min-w-0 truncate text-sm text-muted-foreground">{file ? file.name : "Dosya seçilmedi"}</span>
            </div>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Gıdalardaki tarih türü</legend>
            <div className="grid grid-cols-2 gap-2">
              {(["TETT", "STT"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={foodDateType === t}
                  onClick={() => {
                    setFoodDateType(t);
                    if (preview) void send(true, { dateType: t });
                  }}
                  className={cn(
                    "min-h-12 rounded-xl border px-4 py-2.5 text-left text-sm font-medium",
                    foodDateType === t ? "border-primary bg-primary/10 ring-1 ring-primary" : "bg-background",
                  )}
                >
                  {t} <span className="block text-sm font-normal text-muted-foreground">{dateTypeHelp[t].split(":")[0]}</span>
                </button>
              ))}
            </div>
            <p className="text-sm text-muted-foreground">Gıda dışı ürünlerin tarihleri SKT olarak kaydedilir; lot ayrıntısından tek tek değiştirebilirsiniz.</p>
          </fieldset>

          <div className="grid gap-4">
            <div className="space-y-1.5">
              <label htmlFor="import-plan" className="text-sm font-medium">
                Tablodaki miktarlar hangi planın hedefi olsun?
              </label>
              <select id="import-plan" className={selectClass} value={planId} onChange={(e) => setPlanId(e.target.value)}>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="import-location" className="text-sm font-medium">
                Yeni lotların konumu
              </label>
              <select id="import-location" className={selectClass} value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                <option value="">Konumsuz (sonra tur modunda atayın)</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {error ? (
            <p role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              {error}
            </p>
          ) : null}

          {!preview ? (
            <Button className="h-12 w-full text-base" disabled={!file || busy !== null || !planId} onClick={() => void send(true)} data-testid="import-preview">
              {busy === "preview" ? <Loader2 className="animate-spin" aria-hidden /> : <FileSpreadsheet aria-hidden />}
              Önizle
            </Button>
          ) : null}
        </div>
      </section>

      {preview ? (
        <PreviewView
          file={preview.file}
          plan={preview.plan}
          overrides={overrides}
          filter={filter}
          setFilter={setFilter}
          busy={busy}
          onOverride={changeOverride}
          onApply={() => void send(false)}
          onReset={reset}
        />
      ) : null}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string | number; tone?: "warn" | "ok" }) {
  return (
    <div className="rounded-lg border bg-background p-3">
      <div className={cn("text-xl font-semibold tabular-nums", tone === "warn" && "text-warning-foreground dark:text-warning", tone === "ok" && "text-success")}>{value}</div>
      <div className="text-sm text-muted-foreground">{label}</div>
    </div>
  );
}

function PreviewView({
  file,
  plan,
  overrides,
  filter,
  setFilter,
  busy,
  onOverride,
  onApply,
  onReset,
}: {
  file: FileInfo;
  plan: ImportPlan;
  overrides: Record<number, RowOverride>;
  filter: Filter;
  setFilter: (f: Filter) => void;
  busy: "preview" | "apply" | null;
  onOverride: (row: PlannedRow, value: string) => void;
  onApply: () => void;
  onReset: () => void;
}) {
  const s = plan.summary;
  const rows = useMemo(() => {
    switch (filter) {
      case "create":
        return plan.rows.filter((r) => r.action === "create");
      case "skip":
        return plan.rows.filter((r) => r.action === "skip");
      case "warn":
        return plan.rows.filter((r) => r.warnings.length > 0);
      default:
        return plan.rows;
    }
  }, [plan.rows, filter]);
  const filters: { key: Filter; label: string; count: number }[] = [
    { key: "all", label: "Tümü", count: plan.rows.length },
    { key: "create", label: "Yeni", count: s.created },
    { key: "skip", label: "Atlanan", count: s.skipped },
    { key: "warn", label: "Uyarılı", count: plan.rows.filter((r) => r.warnings.length > 0).length },
  ];

  return (
    <section className="min-w-0 space-y-4 lg:col-span-2 lg:mt-5" aria-labelledby="import-preview-heading" data-testid="import-preview-result">
      <div className={cn(settingsCard, "space-y-3")}>
        <h2 id="import-preview-heading" className="text-[1.1875rem] leading-tight font-semibold tracking-tight">
          Önizleme
        </h2>
        <p className="text-sm text-muted-foreground">
          {file.name} · {file.listSheet ? `"${file.listSheet}" sayfası` : "liste"}
          {file.lotsSheet ? ` + "${file.lotsSheet}"` : ""}
          {file.ordersSheet ? ` + "${file.ordersSheet}"` : ""}
        </p>
        <div className="grid grid-cols-3 gap-2">
          <Stat label="Satır" value={s.listRows} />
          <Stat label="Eşleşen" value={s.matched} tone="ok" />
          <Stat label="Yeni kalem" value={s.newItems} />
          <Stat label="Atlanan" value={s.skipped} tone={s.skipped ? "warn" : undefined} />
          <Stat label="Lot" value={s.lots} />
          <Stat label="Kontrol görevi" value={s.checks} />
        </div>
        {s.orders ? (
          <p className="text-sm">
            <strong>{s.orders}</strong> sipariş, <strong>{s.lines}</strong> satır · toplam <strong>{formatMoney(s.ordersTotal)}</strong>
          </p>
        ) : null}
        {s.sheetLots ? (
          <p className="text-sm text-muted-foreground">
            {s.sheetLots} lot &quot;Lotlar&quot; sayfasından konum, tarih ve durumuyla gelecek; zaten kayıtlı olanlar yeniden eklenmez.
          </p>
        ) : null}
        {s.placeholderLots ? (
          <p className="text-sm text-muted-foreground">
            {s.placeholderLots} lotun miktarı ya da tarihi kesin değil; &quot;kontrol et&quot; olarak işaretlenecek (tur modunda düzeltebilirsiniz).
          </p>
        ) : null}
        {plan.warnings.length ? (
          <ul className="space-y-1 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
            {plan.warnings.map((w) => (
              <li key={w} className="flex gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> {w}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Satır filtresi">
        {filters.map((f) => (
          <button
            key={f.key}
            type="button"
            role="tab"
            aria-selected={filter === f.key}
            onClick={() => setFilter(f.key)}
            className={cn(
              "min-h-11 shrink-0 rounded-full border px-4 text-sm",
              filter === f.key ? "border-primary bg-primary text-primary-foreground" : "bg-background",
            )}
          >
            {f.label} <span className="tabular-nums opacity-80">{f.count}</span>
          </button>
        ))}
      </div>

      <ul className={cn("grid gap-2 lg:grid-cols-2 lg:gap-x-5", busy === "preview" && "opacity-60")} aria-busy={busy === "preview"}>
        {rows.map((r) => (
          <RowCard key={r.rowNumber} row={r} override={overrides[r.rowNumber]} disabled={busy !== null} onOverride={onOverride} />
        ))}
        {rows.length === 0 ? <li className="rounded-xl border p-4 text-sm text-muted-foreground">Bu filtrede satır yok.</li> : null}
      </ul>

      {plan.ignored.length ? (
        <details className="rounded-[1.375rem] bg-card p-4 dark:border lg:px-6">
          <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-medium">Alınmayan {plan.ignored.length} satır (başlık, açıklama, toplam)</summary>
          <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
            {plan.ignored.map((g) => (
              <li key={`${g.sheet}-${g.rowNumber}`}>
                {g.sheet} {g.rowNumber}. satır · {g.reason}
                {g.text ? `: ${g.text}` : ""}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {plan.lots?.length ? <SheetLotsView lots={plan.lots} /> : null}

      {plan.orders.length ? (
        <details className="rounded-[1.375rem] bg-card p-4 dark:border lg:px-6">
          <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-medium">Siparişler ({plan.orders.length})</summary>
          <ul className="mt-2 space-y-2 text-sm">
            {plan.orders.map((o) => (
              <li key={o.key} className="rounded-lg border p-2">
                <div className="font-medium">
                  {o.site}
                  {o.orderNo ? ` #${o.orderNo}` : ""} · {orderStatusLabel[o.status]}
                </div>
                <div className="text-muted-foreground">
                  {o.lines.length} satır · {formatMoney(o.total)}
                  {o.orderedOn ? ` · ${formatLotDate(o.orderedOn, "day")}` : ""}
                </div>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <div className="sticky bottom-24 lg:bottom-4 z-10 flex gap-2 rounded-xl border bg-background/95 p-3 shadow-lg backdrop-blur">
        <Button variant="outline" className="h-12" onClick={onReset} disabled={busy !== null}>
          <RotateCcw aria-hidden /> Vazgeç
        </Button>
        <Button className="h-12 flex-1 text-base" onClick={onApply} disabled={busy !== null || (s.listRows === s.skipped && !s.sheetLots && !s.orders)} data-testid="import-apply">
          {busy === "apply" ? <Loader2 className="animate-spin" aria-hidden /> : <CheckCircle2 aria-hidden />}
          {s.listRows - s.skipped} satırı içe aktar
        </Button>
      </div>
    </section>
  );
}

/** "Lotlar" sayfasının önizlemesi: her satırın kalemi, miktarı, tarihi, konumu ve durumu. */
function SheetLotsView({ lots }: { lots: PlannedLot[] }) {
  const skipped = lots.filter((l) => l.action === "skip").length;
  return (
    <details className="rounded-[1.375rem] bg-card p-4 dark:border lg:px-6" open={skipped > 0} data-testid="import-sheet-lots">
      <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-medium">
        Lotlar ({lots.length - skipped}
        {skipped ? `, ${skipped} atlanacak` : ""})
      </summary>
      <ul className="mt-2 space-y-2 text-sm">
        {lots.map((l) => (
          <li key={l.rowNumber} className={cn("rounded-lg border p-2", l.action === "skip" && "border-dashed opacity-80")}>
            <div className="flex items-start justify-between gap-2">
              <span className="font-medium">
                {l.matchedName ?? l.itemName}
                {l.matchedName && l.matchedName !== l.itemName ? <span className="font-normal text-muted-foreground"> ← {l.itemName}</span> : null}
              </span>
              <span className="shrink-0 text-sm text-muted-foreground">{l.rowNumber}. satır</span>
            </div>
            {l.action === "skip" ? (
              <p className="text-warning-foreground dark:text-warning">Atlanacak: {l.reason}</p>
            ) : (
              <p className="text-muted-foreground">
                {formatNumber(l.quantity, 2)} {l.unit}
                {l.product ? ` · ${l.product}` : ""}
                {l.expiresOn ? ` · ${dateTypeLabel[l.dateType]} ${formatLotDate(l.expiresOn, l.precision)}` : ""}
                {l.location ? ` · ${l.location}` : ""} · {lotStatusLabel[l.status]}
              </p>
            )}
            {l.warnings.length ? (
              <ul className="mt-1 space-y-0.5 text-xs text-warning-foreground dark:text-warning">
                {l.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>
    </details>
  );
}

function RowCard({
  row,
  override,
  disabled,
  onOverride,
}: {
  row: PlannedRow;
  override: RowOverride | undefined;
  disabled: boolean;
  onOverride: (row: PlannedRow, value: string) => void;
}) {
  const value = override?.action ?? (override?.catalogSlug ? `slug:${override.catalogSlug}` : "");
  const target = row.quantity.target;
  return (
    <li className="space-y-2 rounded-[1.375rem] bg-card p-4 dark:border lg:px-6" data-testid="import-row" data-action={row.action}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-medium">
            <span className="mr-1 text-sm tabular-nums text-muted-foreground">{row.rowNumber}.</span>
            {row.name || "(adsız)"}
          </div>
          <div className="text-sm text-muted-foreground">
            {row.category ?? "Kategori yok"}
            {row.priority ? ` · ${priorityLabel[row.priority]}` : ""}
          </div>
        </div>
        {row.action === "match" ? (
          <Badge variant="secondary">Eşleşti</Badge>
        ) : row.action === "create" ? (
          <Badge>Yeni kalem</Badge>
        ) : (
          <Badge variant="outline">Atlanacak</Badge>
        )}
      </div>

      {row.action === "match" && row.match ? (
        <p className="text-sm">
          → {row.match.name}{" "}
          <span className="text-muted-foreground">{row.match.manual ? "(elle)" : `(%${Math.round(row.match.score * 100)})`}</span>
        </p>
      ) : null}
      {row.action === "skip" && row.reason ? <p className="text-sm text-muted-foreground">{row.reason}</p> : null}

      {row.action !== "skip" ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
          {row.quantity.raw ? (
            <>
              <dt className="text-muted-foreground">Hedef</dt>
              <dd>
                {target ? `${target.estimated ? "≈ " : ""}${formatNumber(target.quantity, 2)} ${target.unit}` : "—"}
                {row.quantity.raw && (!target || String(row.quantity.raw) !== `${target.quantity}`) ? (
                  <span className="text-muted-foreground"> · tabloda &quot;{row.quantity.raw}&quot;</span>
                ) : null}
              </dd>
            </>
          ) : null}
          {row.lotsFromSheet ? (
            <>
              <dt className="text-muted-foreground">Stok</dt>
              <dd>Lotlar sayfasından {row.lotsFromSheet} lot</dd>
            </>
          ) : null}
          {row.lot ? (
            <>
              <dt className="text-muted-foreground">Stok</dt>
              <dd>
                {row.lot.placeholder ? "Yer tutucu lot (kontrol et)" : `${formatNumber(row.lot.quantity, 2)} ${row.lot.unit}`}
                {row.lot.expiresOn ? ` · ${row.lot.dateType} ${formatLotDate(row.lot.expiresOn, row.lot.precision)}` : ""}
              </dd>
            </>
          ) : null}
          {row.checkIntervalDays ? (
            <>
              <dt className="text-muted-foreground">Kontrol</dt>
              <dd>{row.checkIntervalDays} günde bir</dd>
            </>
          ) : null}
        </dl>
      ) : null}

      {row.warnings.length ? (
        <ul className="space-y-0.5 text-xs text-warning-foreground dark:text-warning">
          {row.warnings.map((w) => (
            <li key={w} className="flex gap-1">
              <AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden /> {w}
            </li>
          ))}
        </ul>
      ) : null}

      <label className="block">
        <span className="sr-only">{row.rowNumber}. satır için eşleme</span>
        <select className={cn(selectClass, "h-11 text-sm")} value={value} disabled={disabled} onChange={(e) => onOverride(row, e.target.value)}>
          <option value="">Otomatik</option>
          {row.candidates.map((c) => (
            <option key={c.slug} value={`slug:${c.slug}`}>
              → {c.name} (%{Math.round(c.score * 100)})
            </option>
          ))}
          <option value="create">Yeni kalem olarak ekle</option>
          <option value="skip">Bu satırı atla</option>
        </select>
      </label>
    </li>
  );
}

function ReportView({ report, planId, onReset }: { report: ImportReport; planId: string; onReset: () => void }) {
  const warnings = report.messages.filter((m) => m.level === "warning");
  const infos = report.messages.filter((m) => m.level === "info");
  return (
    <section className="min-w-0 space-y-4 lg:col-span-2 lg:mt-5" aria-labelledby="import-report-heading" data-testid="import-report">
      <div className={cn(settingsCard, "space-y-3")}>
        <h2 id="import-report-heading" className="flex items-center gap-2 text-[1.1875rem] leading-tight font-semibold tracking-tight">
          <CheckCircle2 className="size-5 text-success" aria-hidden /> İçe aktarma tamamlandı
        </h2>
        <div className="grid grid-cols-3 gap-2">
          <Stat label="Eklenen" value={report.added} />
          <Stat label="Eşleşen" value={report.matched} tone="ok" />
          <Stat label="Atlanan" value={report.skipped} tone={report.skipped ? "warn" : undefined} />
          <Stat label="Yeni kalem" value={report.itemsCreated} />
          <Stat label="Hedef" value={report.targetsSet} />
          <Stat label="Lot" value={report.lotsCreated} />
        </div>
        <ul className="space-y-1 text-sm text-muted-foreground">
          {report.lotsSkipped ? <li>{report.lotsSkipped} lot zaten kayıtlı ya da stokta olduğu için eklenmedi.</li> : null}
          {report.locationsCreated ? <li>{report.locationsCreated} yeni konum açıldı.</li> : null}
          {report.productsCreated ? <li>{report.productsCreated} ürün eklendi.</li> : null}
          {report.checksCreated ? <li>{report.checksCreated} kontrol görevi oluşturuldu.</li> : null}
          {report.ordersCreated || report.ordersSkipped ? (
            <li>
              {report.ordersCreated} sipariş ({report.linesCreated} satır, {formatMoney(report.ordersTotal)}) eklendi
              {report.ordersSkipped ? `; ${report.ordersSkipped} sipariş zaten kayıtlıydı` : ""}.
            </li>
          ) : null}
        </ul>
      </div>

      {warnings.length || infos.length ? (
        <details className="rounded-[1.375rem] bg-card p-4 dark:border lg:px-6" open={warnings.length > 0 && warnings.length <= 10}>
          <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-medium">
            Notlar ({warnings.length} uyarı, {infos.length} bilgi)
          </summary>
          <ul className="mt-2 space-y-1 text-sm">
            {[...warnings, ...infos].map((m, i) => (
              <li key={i} className={m.level === "warning" ? "text-warning-foreground dark:text-warning" : "text-muted-foreground"}>
                {m.sheet ? `${m.sheet}${m.rowNumber ? ` ${m.rowNumber}. satır` : ""}: ` : ""}
                {m.text}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <div className="grid gap-2 sm:grid-cols-3">
        <Button asChild className="h-12">
          <Link href={`/plan?plan=${planId}`}>Planı gör</Link>
        </Button>
        <Button asChild variant="outline" className="h-12">
          <Link href="/envanter">Envanter</Link>
        </Button>
        <Button variant="outline" className="h-12" onClick={onReset}>
          Başka dosya
        </Button>
      </div>
    </section>
  );
}
