"use client";

/**
 * Nottan güncelleme (SPEC §5.20): yapıştırılan metin → satırlar kayıtlarla eşleşir → önce/sonra gözden geçirilir →
 * tek seferde yazılır. Hiçbir şey son düğmeye basılmadan değişmez.
 */
import { ArrowRight, CheckCircle2, ClipboardPaste, Loader2 } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { applyPasteAction, type PasteReading, readPasteAction } from "@/app/(app)/envanter/metin/actions";
import { Field, inputClass, NativeSelect, StickyActions, SwitchRow, TextArea, TextInput } from "@/components/app/form";
import { showSettledToast } from "@/components/app/settled-toast";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { formatLotDate } from "@/lib/dates";
import { formatQuantity } from "@/lib/i18n/tr";
import { lotLabel, type PasteLot, type ProposedQuantity, quantityForLots, quantityForNew, type SplitLots } from "@/lib/paste/match";
import { PASTE_MAX_CHARS } from "@/lib/paste/parse";
import { RECEIPT_CATEGORIES, type ReceiptCategory } from "@/lib/receipt/lines";
import { cn } from "@/lib/utils";

interface Option {
  id: string;
  name: string;
  category: string;
}

type Source = PasteReading["rows"][number];

interface Row {
  key: string;
  source: Source;
  include: boolean;
  open: boolean;
  /** `lot:<id>` günceller, `kalem:<id>` var olan kalemde yeni kayıt, `yeni:<kategori>` yeni kalem */
  target: string;
  quantity: string;
  unit: string;
  kept: boolean;
  packs?: ProposedQuantity["packs"];
  split?: SplitLots;
  date: string;
  precision: "day" | "month" | "year" | null;
}

const EXAMPLE = "Örnek:\nEtimek 4 adet skt 15.09.2027\nMakarna 2 paket skt 01.06.2028\n8 adet AA pil skt 03.2033";

const parseQty = (s: string) => {
  const n = Number(s.replace(",", ".").trim());
  return Number.isFinite(n) && n > 0 ? n : null;
};

const decimal = (n: number) => String(n).replace(".", ",");

const lotOf = (target: string, lots: Map<string, PasteLot>) => (target.startsWith("lot:") ? lots.get(target.slice(4)) : undefined);

/** `otherTargets`: öteki satırların hedefleri */
function proposal(source: Source, target: string, lots: Map<string, PasteLot>, otherTargets: string[]) {
  const lot = lotOf(target, lots);
  const q = lot ? quantityForLots(source, lot, lots.values(), new Set(otherTargets.map((t) => t.slice(4)))) : { ...quantityForNew(source), split: undefined };
  return { quantity: decimal(q.quantity), unit: q.unit, kept: q.kept, packs: q.packs, split: q.split };
}

const keepsQuantity = (r: Row, lot: PasteLot) => parseQty(r.quantity) === lot.quantity && r.unit === lot.unit;

type State = "same" | "update" | "new";

function rowState(r: Row, lots: Map<string, PasteLot>): State {
  const lot = lotOf(r.target, lots);
  if (!lot) return "new";
  const dateSame = !r.date || (r.date === lot.expiresOn && (r.precision ?? "day") === (lot.datePrecision ?? "day"));
  return keepsQuantity(r, lot) && dateSame ? "same" : "update";
}

const badge: Record<State, { text: string; className: string }> = {
  same: { text: "Aynı", className: "bg-muted text-muted-foreground" },
  update: { text: "Güncellenir", className: "bg-primary/10 text-foreground" },
  new: { text: "Yeni", className: "bg-success/15 text-foreground" },
};

export function PasteApp({ today, ai, catalog, locations }: { today: string; ai: boolean; catalog: Option[]; locations: { id: string; name: string }[] }) {
  const [text, setText] = useState("");
  const [reading, setReading] = useState<PasteReading | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [locationId, setLocationId] = useState(locations.length === 1 ? locations[0].id : "");
  const [datesOnly, setDatesOnly] = useState(false);
  const [saved, setSaved] = useState<{ updated: number; created: number } | null>(null);
  const { pending, run } = useAction();

  const lots = useMemo(() => new Map((reading?.lots ?? []).map((l) => [l.id, l])), [reading]);
  const items = useMemo(() => new Map(catalog.map((c) => [c.id, c.name])), [catalog]);
  // Açılan satırlarda aynı seçenekler: bir kez hazırlanır
  const options = useMemo(
    () => (
      <>
        <optgroup label="Bu kaydı güncelle">
          {[...lots.values()]
            .sort((a, b) => lotLabel(a).localeCompare(lotLabel(b), "tr"))
            .map((l) => (
              <option key={l.id} value={`lot:${l.id}`}>
                {lotLabel(l)} · {formatQuantity(l.quantity, l.unit)} · {formatLotDate(l.expiresOn, l.datePrecision)}
                {l.location ? ` · ${l.location}` : ""}
              </option>
            ))}
        </optgroup>
        <optgroup label="Yeni kayıt ekle">
          {[...catalog]
            .sort((a, b) => a.name.localeCompare(b.name, "tr"))
            .map((c) => (
              <option key={c.id} value={`kalem:${c.id}`}>
                Yeni kayıt · {c.name}
              </option>
            ))}
        </optgroup>
        <optgroup label="Yeni kalem aç">
          {RECEIPT_CATEGORIES.map((c) => (
            <option key={c} value={`yeni:${c}`}>
              Yeni kalem · {c}
            </option>
          ))}
        </optgroup>
      </>
    ),
    [lots, catalog],
  );

  const read = () => {
    setError(null);
    void run(() => readPasteAction(text), {
      success: null,
      errorToast: false,
      onError: setError,
      onSuccess: (r) => {
        const byId = new Map(r.lots.map((l) => [l.id, l]));
        setReading(r);
        const targets = r.rows.map((s) => (s.lotId ? `lot:${s.lotId}` : s.catalogItemId ? `kalem:${s.catalogItemId}` : `yeni:${s.category}`));
        setRows(
          r.rows.map((source, i) => {
            const target = targets[i];
            const p = proposal(source, target, byId, targets.filter((_, j) => j !== i));
            return {
              key: String(i),
              source,
              include: true,
              open: !!source.badDate || p.kept || p.split?.matches === false,
              target,
              ...p,
              date: source.date?.iso ?? "",
              precision: source.date?.precision ?? null,
            };
          }),
        );
        window.scrollTo({ top: 0 });
      },
    });
  };

  const update = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  // "Yalnızca tarihleri işle": eşleşen kayıtlarda miktar stoktaki gibi kalır; satırın kendi değeri saklanır, seçenek kapanınca döner
  const shown = rows.map((r) => {
    const lot = datesOnly ? lotOf(r.target, lots) : undefined;
    return lot ? { ...r, quantity: decimal(lot.quantity), unit: lot.unit, kept: false, packs: undefined } : r;
  });
  const chosen = shown.filter((r) => r.include);
  const quantityChanges = rows.filter((r) => {
    const lot = lotOf(r.target, lots);
    return r.include && lot && !keepsQuantity(r, lot);
  }).length;
  const count = (s: State) => chosen.filter((r) => rowState(r, lots) === s).length;

  const save = () => {
    const fail = (r: Row, message: string) => {
      update(r.key, { open: true });
      setError(message);
    };
    const bad = chosen.find((r) => parseQty(r.quantity) === null);
    if (bad) return fail(bad, `“${bad.source.name}” için miktar girin.`);
    const seen = new Map<string, Row>();
    for (const r of chosen) {
      if (!r.target.startsWith("lot:")) continue;
      const other = seen.get(r.target);
      if (other) return fail(r, `“${other.source.name}” ve “${r.source.name}” aynı kaydı güncelliyor. Birini “Yeni kayıt” yapın.`);
      seen.set(r.target, r);
    }
    setError(null);
    void run(
      () =>
        applyPasteAction({
          locationId: locationId || null,
          rows: chosen.flatMap((r) => {
            const lot = lotOf(r.target, lots);
            const id = r.target.slice(r.target.indexOf(":") + 1);
            const quantity = parseQty(r.quantity)!;
            const date = { name: r.source.name, expiresOn: r.date || null, datePrecision: r.date ? (r.precision ?? "day") : null, dateType: r.source.dateType };
            // Ayrı kayıtlardaki ürün: tarih hepsine, miktarlar yerinde
            const rest = r.split?.matches && r.date ? r.split.others.filter((o) => !seen.has(`lot:${o}`)) : [];
            const main = {
              ...date,
              ...(lot ? { lotId: lot.id } : r.target.startsWith("kalem:") ? { catalogItemId: id } : { newCategory: id as ReceiptCategory }),
              // Nottan gelmeyen ya da çevrilemeyen miktar yazılmaz
              quantity: lot && keepsQuantity(r, lot) ? null : quantity,
              unit: r.unit,
            };
            return [main, ...rest.map((lotId) => ({ ...date, lotId, quantity: null, unit: r.unit }))];
          }),
        }),
      {
        success: null,
        errorToast: false,
        onError: setError,
        onSuccess: (d) => {
          showSettledToast(d.settled);
          setSaved({ updated: d.updated, created: d.created });
          window.scrollTo({ top: 0 });
        },
      },
    );
  };

  const errorBox = error ? (
    <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm" data-testid="paste-error">
      {error}
    </p>
  ) : null;

  if (saved) {
    return (
      <section className="space-y-4" data-testid="paste-saved">
        <div className="space-y-1 rounded-[1.375rem] border border-success/40 bg-success/10 p-4">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <CheckCircle2 className="size-6 text-success" aria-hidden /> Envanter güncellendi
          </h2>
          <p className="text-sm">
            {saved.updated} kayıt nottaki haliyle, {saved.created} yeni kayıt eklendi.
          </p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <Button asChild className="h-12">
            <Link href="/envanter">Envantere git</Link>
          </Button>
          <Button
            variant="outline"
            className="h-12"
            onClick={() => {
              setText("");
              setReading(null);
              setRows([]);
              setDatesOnly(false);
              setSaved(null);
            }}
          >
            Başka not yapıştır
          </Button>
        </div>
      </section>
    );
  }

  if (reading) {
    const summary = [
      [count("update"), "güncellenir"],
      [count("new"), "yeni eklenir"],
      [count("same"), "aynı kalır"],
    ].filter(([n]) => n);
    return (
      <section className="space-y-4" data-testid="paste-review">
        <div className="space-y-3 rounded-[1.375rem] bg-card p-4 dark:border">
          <p className="font-medium" data-testid="paste-summary">
            {rows.length} satır okundu{summary.length ? `: ${summary.map(([n, t]) => `${n} ${t}`).join(", ")}` : ""}.
          </p>
          {datesOnly || quantityChanges ? (
            <div data-settings className="border-t pt-3">
              <SwitchRow
                label="Yalnızca tarihleri işle"
                description={datesOnly ? "Stoktaki miktarlar aynı kalır." : `${quantityChanges} kaydın miktarı da nottakiyle değişecek.`}
                checked={datesOnly}
                onCheckedChange={setDatesOnly}
              />
            </div>
          ) : null}
          {reading.ai ? null : (
            <p className="rounded-xl border border-warning/50 bg-warning/10 px-3 py-2 text-sm">
              Satırlar yalnızca ad benzerliğiyle eşleşti. “Yeni” görünen ürün zaten kayıtlıysa “Düzelt”ten kaydı seçin.
            </p>
          )}
          {reading.skipped.length ? (
            <div className="rounded-xl border border-warning/50 bg-warning/10 px-3 py-2 text-sm" data-testid="paste-skipped">
              <p className="font-medium">{reading.skipped.length} satır atlandı (ürünün yanında miktar ya da tarih yok):</p>
              <ul className="list-inside list-disc">
                {reading.skipped.slice(0, 8).map((s, i) => (
                  <li key={i} className="break-words">
                    {s}
                  </li>
                ))}
              </ul>
              {reading.skipped.length > 8 ? <p>ve {reading.skipped.length - 8} satır daha</p> : null}
            </div>
          ) : null}
          {reading.truncated ? <p className="text-sm">Not çok uzun: yalnızca baştaki {rows.length} satır alındı. Kalanını ayrıca yapıştırın.</p> : null}
          {count("new") ? (
            <Field label="Yeni kayıtlar nereye konsun?" htmlFor="paste-location">
              <NativeSelect
                id="paste-location"
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                placeholder="Konum seçin (isteğe bağlı)"
                options={locations.map((l) => ({ value: l.id, label: l.name }))}
              />
            </Field>
          ) : null}
        </div>

        <ul className="divide-y overflow-hidden rounded-[1.375rem] bg-card dark:border" aria-label="Not satırları">
          {shown.map((r) => {
            const lot = lotOf(r.target, lots);
            const state = rowState(r, lots);
            const quantity = parseQty(r.quantity);
            // Ürün ayrı kayıtlardaysa toplamı gösterilir
            const total = r.split?.matches && lot && keepsQuantity(r, lot) ? r.split.total : null;
            const after = quantity === null ? "Miktar yok" : formatQuantity(total ?? quantity, r.unit);
            const target = lot
              ? lotLabel(lot)
              : r.target.startsWith("kalem:")
                ? (items.get(r.target.slice(6)) ?? "")
                : `Yeni kalem · ${r.target.slice(5)}`;
            return (
              <li key={r.key} className="px-4 py-3" data-testid="paste-row" data-state={state}>
                <div className={cn("flex items-start gap-3", !r.include && "opacity-60")}>
                  <label className="-m-3 flex size-12 shrink-0 items-center justify-center">
                    <input
                      type="checkbox"
                      className="size-5 accent-primary"
                      checked={r.include}
                      onChange={(e) => update(r.key, { include: e.target.checked })}
                      aria-label={`${r.source.name} uygulansın`}
                    />
                  </label>
                  <div className="min-w-0 flex-1 sm:grid sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:gap-6">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 leading-snug font-medium break-words">
                        {r.source.name}
                        <span className={cn("rounded-full px-2 py-0.5 text-sm font-normal", badge[state].className)}>{badge[state].text}</span>
                      </p>
                      <p className="text-sm break-words text-muted-foreground">{target}</p>
                    </div>
                    <p className="mt-1 text-sm tabular-nums sm:mt-0 sm:text-right">
                      {lot && state === "update" ? (
                        <span className="block text-muted-foreground">
                          <span className="sr-only">Önce: </span>
                          {formatQuantity(total ?? lot.quantity, lot.unit)}, {formatLotDate(lot.expiresOn, lot.datePrecision)}
                          <ArrowRight className="mx-1 inline size-3.5 align-[-2px]" aria-hidden />
                          <span className="sr-only">Sonra: </span>
                        </span>
                      ) : null}
                      <span className="block font-medium">
                        {after}, {r.date ? formatLotDate(r.date, r.precision) : lot ? formatLotDate(lot.expiresOn, lot.datePrecision) : "Tarih yok"}
                      </span>
                      {total !== null ? <span className="block text-muted-foreground">{r.split!.others.length + 1} ayrı kayıtta</span> : null}
                      {r.packs && quantity === r.packs.count * r.packs.inner ? (
                        <span className="block text-muted-foreground">
                          {r.packs.count} paket × {r.packs.inner}
                        </span>
                      ) : null}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    className="-my-2 -mr-2 h-12 shrink-0 px-3"
                    aria-expanded={r.open}
                    aria-label={`${r.source.name}: ${r.open ? "kapat" : "düzelt"}`}
                    onClick={() => update(r.key, { open: !r.open })}
                  >
                    {r.open ? "Kapat" : "Düzelt"}
                  </Button>
                </div>
                {r.open ? (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2 sm:pl-8">
                    <Field label="Ne yapılsın?" htmlFor={`paste-target-${r.key}`} className="sm:col-span-2">
                      <select
                        id={`paste-target-${r.key}`}
                        className={inputClass}
                        value={r.target}
                        onChange={(e) => update(r.key, { target: e.target.value, include: true, ...proposal(r.source, e.target.value, lots, rows.flatMap((x) => (x.key === r.key ? [] : [x.target]))) })}
                      >
                        {options}
                      </select>
                    </Field>
                    {datesOnly && lot ? null : (
                      <Field
                        label={`Miktar (${r.unit})`}
                        htmlFor={`paste-qty-${r.key}`}
                        hint={r.kept && r.source.quantity !== null ? `Notta ${formatQuantity(r.source.quantity, r.source.unit ?? "adet")} yazıyor, paket boyutu bilinmiyor: kayıttaki miktar kaldı.` : undefined}
                      >
                        <TextInput id={`paste-qty-${r.key}`} inputMode="decimal" value={r.quantity} onChange={(e) => update(r.key, { quantity: e.target.value })} />
                      </Field>
                    )}
                    <Field
                      label="Son tarih"
                      htmlFor={`paste-date-${r.key}`}
                      error={r.source.badDate && !r.date ? `Notta “${r.source.badDate}” yazıyor, böyle bir tarih yok ya da çok uzak.` : null}
                      hint={r.precision === "month" ? "Notta yalnızca ay yazıyor: ayın son günü sayılır." : undefined}
                    >
                      <TextInput id={`paste-date-${r.key}`} type="date" value={r.date} onChange={(e) => update(r.key, { date: e.target.value, precision: e.target.value ? "day" : null })} />
                    </Field>
                    <p className="text-sm break-words text-muted-foreground sm:col-span-2">Nottaki satır: {r.source.text}</p>
                  </div>
                ) : null}
                {r.split && !r.split.matches && lot ? (
                  <p className="mt-3 rounded-xl border border-warning/50 bg-warning/10 px-3 py-2 text-sm sm:ml-8" data-testid="paste-split">
                    Bu ürün stokta {r.split.others.length + 1} ayrı kayıtta, toplam {formatQuantity(r.split.total, lot.unit)}; notla tutmuyor. Yalnızca bu kayda tarih yazılır, miktarlar değişmez. Envanter’de kayıtları
                    birleştirip notu yeniden okutabilirsiniz.
                  </p>
                ) : null}
                {r.include && r.date && r.date < today ? <p className="mt-1 pl-8 text-sm font-medium text-destructive">Bu tarih geçmiş.</p> : null}
              </li>
            );
          })}
        </ul>

        {errorBox}
        <StickyActions>
          <Button
            variant="outline"
            className="h-12"
            disabled={pending}
            onClick={() => {
              setReading(null);
              setError(null);
            }}
          >
            Nota dön
          </Button>
          <Button className="h-12 flex-1" onClick={save} disabled={pending || chosen.length === 0} aria-busy={pending} data-testid="paste-save">
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
            Envantere işle ({chosen.length})
          </Button>
        </StickyActions>
      </section>
    );
  }

  return (
    <section className="space-y-4 rounded-[1.375rem] bg-card p-4 dark:border" data-testid="paste-input">
      <Field label="Notunuz" htmlFor="paste-text" hint="Her satıra bir ürün: adı, miktarı ve son tarihi. Sıra ve yazım önemli değil.">
        <TextArea
          id="paste-text"
          rows={10}
          maxLength={PASTE_MAX_CHARS}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={EXAMPLE}
          disabled={pending}
          autoCapitalize="sentences"
          spellCheck={false}
        />
      </Field>
      {errorBox}
      <Button className="h-12 w-full" onClick={read} disabled={pending || !text.trim()} aria-busy={pending} data-testid="paste-read">
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <ClipboardPaste aria-hidden />}
        {pending ? "Eşleştiriliyor…" : "Notu oku"}
      </Button>
      <p className="text-sm text-muted-foreground">
        Önce ne değişeceğini görürsünüz; siz onaylayana kadar envanter aynı kalır.
        {ai
          ? " Satırlar ve stoktaki ürünlerinizin adı, miktarı ve tarihi eşleştirme için Anthropic'e (Claude, ABD) gönderilir; Kiler notu saklamaz. Her okuma, hanenin günlük okuma hakkından düşer."
          : ""}
      </p>
    </section>
  );
}
