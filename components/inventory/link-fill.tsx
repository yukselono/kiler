"use client";

/** Ürün sayfasının bağlantısından doldurma (SPEC §5.22): sayfa okunur, bilgiler forma yazılır; kaydetmek kullanıcıya kalır. */
import { Link2, Loader2 } from "lucide-react";
import { useState } from "react";
import { TextInput } from "@/components/app/form";
import { Button } from "@/components/ui/button";
import { readLinkedProduct } from "@/lib/ai/photo-client";
import { formatNumber } from "@/lib/i18n/tr";
import { type LinkProduct, productUrlFrom } from "@/lib/product-link";
import { candidateTitle } from "@/lib/receipt/lookup";

const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");

function facts(p: LinkProduct): string[] {
  const out: string[] = [];
  if (p.size !== null) out.push(`${p.units > 1 ? `${p.units} × ` : ""}${formatNumber(p.size, 2)} ${p.sizeUnit}`);
  if (p.kcalPer100 !== null) out.push(`100 ${p.sizeUnit === "ml" || p.sizeUnit === "L" ? "ml" : "g"} = ${formatNumber(p.kcalPer100, 0)} kcal`);
  return out;
}

export function LinkFill({
  householdId,
  exclude,
  autoFocus,
  onFill,
}: {
  householdId: string;
  /** Eşleşmede önerilmeyecek kalem (kaydın kendi belirsiz adlı kalemi) */
  exclude: string | null;
  autoFocus?: boolean;
  /** Formu doldurur; kullanıcının bilmesi gereken değişiklikleri döndürür */
  onFill: (p: LinkProduct) => string[];
}) {
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ product: LinkProduct; notes: string[] } | null>(null);

  async function read() {
    if (pending) return;
    setResult(null);
    const url = productUrlFrom(text);
    if (!url) return setError("Bu bir ürün sayfası bağlantısı değil. Marketin sitesinden ürünün bağlantısını kopyalayın.");
    setError(null);
    setText(url);
    setPending(true);
    const res = await readLinkedProduct(url, householdId, exclude);
    setPending(false);
    if (!res.ok) return setError(res.error);
    setResult({ product: res.product, notes: onFill(res.product) });
  }

  return (
    <section className="rounded-2xl border bg-card p-4" aria-labelledby="baglanti" data-testid="link-fill">
      <div>
        <h2 id="baglanti" className="font-semibold">
          Ürün bağlantısı
        </h2>
        <p id="baglanti-aciklama" className="text-sm text-muted-foreground">
          Marketin sitesinden ürünün bağlantısını yapıştırın; adı, gramı ve kalorisi forma yazılır.
        </p>
      </div>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <TextInput
          inputMode="url"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus={autoFocus}
          placeholder="https://…"
          aria-labelledby="baglanti"
          aria-describedby="baglanti-aciklama"
          aria-invalid={!!error}
          value={text}
          maxLength={2000}
          disabled={pending}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            void read();
          }}
        />
        <Button type="button" variant="outline" className="h-12 shrink-0" onClick={() => void read()} disabled={pending || !text.trim()} data-testid="link-read">
          {pending ? <Loader2 className="animate-spin motion-reduce:animate-none" /> : <Link2 />} {pending ? "Okunuyor…" : "Bilgileri al"}
        </Button>
      </div>
      <div aria-live="polite">
        {pending ? <p className="mt-3 text-sm text-muted-foreground">Ürün sayfası okunuyor, yarım dakika sürebilir.</p> : null}
        {error ? <p className="mt-3 text-sm font-medium text-destructive">{error}</p> : null}
        {result ? (
          <div className="mt-3 space-y-1 rounded-xl bg-secondary/60 p-3 text-sm" data-testid="link-result">
            <p className="text-base font-medium break-words">{candidateTitle(result.product)}</p>
            {facts(result.product).length ? <p className="tabular-nums">{facts(result.product).join(" · ")}</p> : null}
            {result.product.foundOn ? (
              <p>Sayfa açılamadı; bilgiler {hostOf(result.product.foundOn)} sayfasından. Ambalajla karşılaştırın.</p>
            ) : null}
            {result.product.category === "Gıda" && result.product.kcalPer100 === null ? <p>Sayfada kalori yazmıyor; gıda gününde tahmin kullanılır.</p> : null}
            {result.notes.map((n) => (
              <p key={n}>{n}</p>
            ))}
            <p className="text-muted-foreground">Aşağıya yazıldı. Kontrol edip kaydedin.</p>
          </div>
        ) : null}
      </div>
    </section>
  );
}
