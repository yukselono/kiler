"use client";

import { CalendarPlus, Copy, RefreshCw, Trash } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { deleteCalendarFeedAction, type FeedLinks, rotateCalendarFeedAction } from "@/app/(app)/ayarlar/takvim/actions";
import { Button } from "@/components/ui/button";
import { SectionTitle } from "./settings-header";
import { useAction } from "./use-action";

const when = (iso: string) => new Date(iso).toLocaleString("tr-TR", { dateStyle: "medium", timeStyle: "short" });

export function CalendarFeedManager({ status }: { status: { rotatedAt: string; lastAccessedAt: string | null } | null }) {
  const [links, setLinks] = useState<FeedLinks | null>(null);
  const { pending, run } = useAction();
  const exists = !!status || !!links;

  const rotate = () => {
    if (exists && !window.confirm("Bağlantı yenilensin mi? Eski bağlantıyla abone olunan takvimler güncellenmez; yeni bağlantıyla yeniden abone olmanız gerekir.")) return;
    run(() => rotateCalendarFeedAction(), {
      success: exists ? "Yeni bağlantı oluşturuldu; eski bağlantı artık çalışmıyor." : "Takvim bağlantısı oluşturuldu.",
      onSuccess: (l) => setLinks(l),
    });
  };

  const remove = () => {
    if (!window.confirm("Takvim bağlantısı silinsin mi? Abone olunan takvimler güncellenmeyi bırakır.")) return;
    run(() => deleteCalendarFeedAction(), { success: "Takvim bağlantısı silindi.", onSuccess: () => setLinks(null) });
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Bağlantı kopyalandı.");
    } catch {
      toast.error("Kopyalanamadı; bağlantıyı seçip elle kopyalayın.");
    }
  };

  return (
    <div className="space-y-4">
      <p className="rounded-xl border bg-muted/40 p-3 text-sm text-muted-foreground">
        Bağlantı size özeldir ve üye olduğunuz tüm hanelerin takvimini içerir. Bağlantıyı bilen herkes bu takvimi görebilir (ürün adları,
        çocukların takma adları); paylaşmayın. Şüphelenirseniz yenileyin ya da silin.
      </p>

      {links ? (
        <section className="space-y-3 rounded-2xl border-2 border-primary/40 p-4" aria-labelledby="yeni-baglanti">
          <h2 id="yeni-baglanti" className="font-semibold">
            Bağlantınız
          </h2>
          <p className="text-sm text-muted-foreground">Bu bağlantı yalnızca şimdi gösterilir. Kopyalayın ya da doğrudan takviminize ekleyin.</p>
          <label className="block text-sm">
            <span className="sr-only">Takvim bağlantısı</span>
            <input
              readOnly
              value={links.https}
              onFocus={(e) => e.currentTarget.select()}
              className="h-12 w-full rounded-lg border bg-background px-3 font-mono text-xs"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" className="h-12" onClick={() => void copy(links.https)}>
              <Copy aria-hidden /> Kopyala
            </Button>
            <Button asChild className="h-12">
              <a href={links.webcal}>
                <CalendarPlus aria-hidden /> Takvimde aç
              </a>
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            iPhone/Mac: &quot;Takvimde aç&quot; abone olur. Google Takvim: bilgisayarda Diğer takvimler → URL ile ekle, bağlantıyı yapıştırın. Takvim
            uygulamaları genellikle birkaç saatte bir günceller.
          </p>
        </section>
      ) : null}

      <section aria-labelledby="durum">
        <SectionTitle id="durum">Durum</SectionTitle>
        <div className="space-y-3 rounded-2xl border bg-card p-4 text-sm">
          {status ? (
            <p>
              Bağlantı var · son yenileme {when(status.rotatedAt)}
              {status.lastAccessedAt ? ` · takvim en son ${when(status.lastAccessedAt)} güncelledi` : " · henüz bir takvim uygulaması kullanmadı"}.
            </p>
          ) : links ? null : (
            <p>Henüz takvim bağlantınız yok.</p>
          )}
          <div className="grid gap-2 sm:grid-cols-2">
            <Button type="button" className="h-12" disabled={pending} onClick={rotate}>
              {exists ? <RefreshCw aria-hidden /> : <CalendarPlus aria-hidden />}
              {exists ? "Bağlantıyı yenile" : "Bağlantı oluştur"}
            </Button>
            {exists ? (
              <Button type="button" variant="destructive" className="h-12" disabled={pending} onClick={remove}>
                <Trash aria-hidden /> Bağlantıyı sil
              </Button>
            ) : null}
          </div>
          {status && !links ? (
            <p className="text-xs text-muted-foreground">
              Güvenlik için bağlantı yalnızca oluşturulduğunda gösterilir. Yeniden görmek için yenileyin (eski bağlantı çalışmayı bırakır).
            </p>
          ) : null}
        </div>
      </section>

      <section aria-labelledby="icerik">
        <SectionTitle id="icerik">Takvimde neler var?</SectionTitle>
        <ul className="list-inside list-disc space-y-1 text-sm text-muted-foreground">
          <li>Ürünlerin son tarihleri ve 14 gün önceden hatırlatma</li>
          <li>Zamanı gelen kontroller (şarj, pil testi, basınç, çanta gözden geçirme)</li>
          <li>Kış ve yaz hazırlığı tarihleri (her yıl)</li>
          <li>Siparişlerin tahmini teslim tarihleri</li>
          <li>Bebek ve çocukların yaş dönümleri (ek gıda, beden kontrolü…)</li>
        </ul>
      </section>
    </div>
  );
}
