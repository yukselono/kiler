"use client";

/** Eksik ürün bilgisini internetten bulma ve onaylama (SPEC §5.24): Envanter → "Bilgileri tamamla" ve kaydın kendi sayfası. */
import { ExternalLink, Link2, Loader2, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { fillProductsAction, undoFillAction } from "@/app/(app)/envanter/product-actions";
import { NativeSelect } from "@/components/app/form";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { lookupReceiptProducts } from "@/lib/ai/photo-client";
import { formatNumber, formatQuantity } from "@/lib/i18n/tr";
import { type FillRow, fillFromCandidate, fittingCandidates } from "@/lib/inventory/fill";
import { candidateSize, candidateTitle, LOOKUP_MAX_LINES, type LookupCandidate, MARKETS, questionKey } from "@/lib/receipt/lookup";

interface Found {
  candidates: LookupCandidate[];
  pick: number;
  use: boolean;
  /** Model emin değildi: seçim kullanıcının */
  unsure: boolean;
}

const same = (a: FillRow, b: FillRow) => a.market === b.market && questionKey(a.question) === questionKey(b.question);

/** `single`: kaydın kendi sayfası; seçim kutusu ve liste başlığı yoktur. */
export function ProductFill({ householdId, rows, single }: { householdId: string; rows: FillRow[]; single?: boolean }) {
  const [found, setFound] = useState<Record<string, Found>>({});
  const [off, setOff] = useState<Record<string, true>>({});
  const [progress, setProgress] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const { pending, run } = useAction();
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);

  const wanted = rows.filter((r) => !off[r.id] && !found[r.id]?.candidates.length);
  const ready = rows.filter((r) => found[r.id]?.use && found[r.id].candidates.length);

  async function search() {
    setNote(null);
    // Aynı ürün bir kez sorulur; her market kendi sitesinde aranır
    const asked: FillRow[] = [];
    for (const r of wanted) if (!asked.some((a) => same(a, r))) asked.push(r);
    const markets = [...new Set(asked.map((r) => r.market))];
    let hits = 0;
    let done = 0;
    let error: string | null = null;
    let left = 0;
    for (const market of markets) {
      const all = asked.filter((r) => r.market === market);
      const group = all.slice(0, LOOKUP_MAX_LINES);
      left += all.length - group.length;
      setProgress(`${MARKETS.find((m) => m.id === market)?.name ?? "İnternet"} · ${done + group.length}/${asked.length}`);
      const res = await lookupReceiptProducts({ market, store: group[0].store, lines: group.map((r) => r.question) }, householdId);
      if (!alive.current) return;
      if (!res.ok) {
        error = res.error;
        break;
      }
      done += group.length;
      const next: Record<string, Found> = {};
      group.forEach((g, i) => {
        const result = res.results[i];
        const candidates = fittingCandidates(g, result?.candidates ?? []);
        if (candidates.length) hits++;
        const sure = !!result?.sure && candidates[0] === result.candidates[0];
        for (const r of rows) if (same(r, g)) next[r.id] = { candidates, pick: 0, use: candidates.length > 0 && (sure || !!single), unsure: !sure };
      });
      setFound((f) => ({ ...f, ...next }));
    }
    setProgress(null);
    setNote(
      [done ? (single ? (hits ? null : "Bulunamadı.") : `${done} üründen ${hits} tanesi bulundu.`) : null, error, left ? `${left} ürün daha var: yeniden arayın.` : null]
        .filter(Boolean)
        .join(" ") || null,
    );
  }

  function save() {
    const input = ready.map((r) => {
      const { quantity, unit, ...product } = fillFromCandidate(r, found[r.id].candidates[found[r.id].pick]);
      return { lotId: r.id, version: r.version, quantity, unit, product: { ...product, url: found[r.id].candidates[found[r.id].pick].url } };
    });
    void run(() => fillProductsAction(input), {
      success: (r) => [`${r.prev.length} kayıt tamamlandı.`, r.skipped ? `${r.skipped} kayıt bu sırada değiştiği için atlandı.` : null].filter(Boolean).join(" "),
      undo: (r) => (r.prev.length ? { action: () => undoFillAction(r.prev), success: "Kayıtlar eski haline döndü." } : undefined),
      onSuccess: () => setFound({}),
    });
  }

  const patch = (id: string, p: Partial<Found>) => setFound((f) => ({ ...f, [id]: { ...f[id], ...p } }));

  const searchButton = wanted.length ? (
    <Button
      variant={ready.length ? "outline" : single ? "outline" : "default"}
      className="h-12 w-full sm:w-auto"
      disabled={!!progress || pending}
      aria-busy={!!progress}
      onClick={() => void search()}
      data-testid="fill-search"
    >
      {progress ? <Loader2 className="animate-spin" aria-hidden /> : <Search aria-hidden />}
      {progress ? "Aranıyor…" : single ? "Adından bul" : Object.keys(found).length ? "Bulunamayanları yeniden ara" : `${wanted.length} ürünü ara`}
    </Button>
  ) : null;

  const status = (
    <p className="text-sm empty:hidden" role="status">
      {progress ? `${progress}. Bir iki dakika sürebilir, bu sayfada kalın.` : note}
    </p>
  );

  return (
    <div className="space-y-4" data-testid="product-fill">
      {single ? null : (
        <div className="space-y-3">
          {searchButton}
          {status}
        </div>
      )}
      {single && !found[rows[0].id]?.candidates.length ? (
        <>
          {searchButton}
          {status}
        </>
      ) : (
        <ul className={single ? "" : "divide-y rounded-[1.375rem] bg-card dark:border"}>
          {rows.map((r) => (
            <FillItem
              key={r.id}
              row={r}
              found={found[r.id]}
              single={single}
              checked={found[r.id]?.candidates.length ? found[r.id].use : !off[r.id]}
              disabled={!!progress || pending}
              onCheck={(v) => {
                if (found[r.id]?.candidates.length) patch(r.id, { use: v });
                else setOff((o) => Object.fromEntries([...Object.keys(o).filter((k) => k !== r.id), ...(v ? [] : [r.id])].map((k) => [k, true as const])));
              }}
              onPick={(pick) => patch(r.id, { pick, use: true, unsure: false })}
            />
          ))}
        </ul>
      )}
      {ready.length ? (
        <div className={single ? "flex flex-wrap gap-2" : "no-print kiler-above-nav sticky z-30 -mx-4 border-t bg-background/95 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/80 lg:mx-0 lg:px-0"}>
          <Button className="h-12 w-full sm:w-auto" disabled={pending || !!progress} onClick={save} data-testid="fill-save">
            {single ? "Kaydet" : `${ready.length} kaydı tamamla`}
          </Button>
          {single ? (
            <Button variant="ghost" className="h-12" disabled={pending} onClick={() => setFound({})}>
              Bu değil
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function FillItem({
  row,
  found,
  single,
  checked,
  disabled,
  onCheck,
  onPick,
}: {
  row: FillRow;
  found?: Found;
  single?: boolean;
  checked: boolean;
  disabled: boolean;
  onCheck: (v: boolean) => void;
  onPick: (i: number) => void;
}) {
  const id = useId();
  const c = found?.candidates[found.pick];
  const fill = c ? fillFromCandidate(row, c) : null;
  const was = formatQuantity(row.quantity, row.unit);
  const now = fill ? formatQuantity(fill.quantity, fill.unit) : was;
  return (
    <li className={single ? "space-y-2" : "space-y-2 px-4 py-3 lg:px-6"} data-testid="fill-row">
      <div className="flex items-start gap-3">
        {single ? null : <Checkbox id={id} className="mt-0.5 size-5" checked={checked} disabled={disabled} onCheckedChange={(v) => onCheck(v === true)} />}
        <label htmlFor={single ? undefined : id} className="min-w-0 flex-1">
          <span className="block leading-snug font-medium break-words">{c ? candidateTitle(c) : row.label}</span>
          {c && fill ? (
            <span className="block text-sm tabular-nums">
              {[candidateSize(c), fill.kcalPerPack ? `${c.units > 1 ? "kutusu " : ""}${formatNumber(fill.kcalPerPack, 0)} kcal` : "kalorisi yazmıyor"].join(" · ")}
            </span>
          ) : null}
          <span className="block text-sm text-muted-foreground tabular-nums">{now === was ? `Stokta ${was}` : `Stokta ${was} → ${now}`}</span>
          {c && !single ? <span className="block text-sm break-words text-muted-foreground">Kayıtta: {row.label}</span> : null}
        </label>
      </div>
      {found ? (
        <div className={single ? "space-y-2" : "space-y-2 pl-8"}>
          {c ? (
            <>
              {found.unsure ? <p className="text-sm font-medium">{found.candidates.length > 1 ? "Kesin değil. Aldığınız çeşidi seçin." : "Kesin değil. Ürün sayfasından kontrol edin."}</p> : null}
              {found.candidates.length > 1 ? (
                <NativeSelect
                  aria-label={`${row.label}: bulunan ürün`}
                  value={String(found.pick)}
                  disabled={disabled}
                  onChange={(e) => onPick(Number(e.target.value))}
                  options={found.candidates.map((x, i) => ({ value: String(i), label: `${candidateSize(x)} · ${x.name}` }))}
                />
              ) : null}
              <a href={c.url} target="_blank" rel="noopener noreferrer" className="-my-2 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline">
                Ürün sayfası <ExternalLink className="size-4" aria-hidden />
                <span className="sr-only">(yeni sekme)</span>
              </a>
            </>
          ) : (
            <p className="flex flex-wrap items-center gap-x-3 text-sm">
              Bulunamadı.
              <Link href={`/envanter/${row.id}/duzenle?baglanti=1`} className="inline-flex min-h-11 items-center gap-1 font-medium text-primary underline-offset-4 hover:underline">
                <Link2 className="size-4" aria-hidden /> Bağlantıdan tamamla
              </Link>
            </p>
          )}
        </div>
      ) : null}
    </li>
  );
}
