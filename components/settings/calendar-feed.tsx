"use client";

import { CalendarPlus, Copy, RefreshCw, Trash } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { deleteCalendarFeedAction, type FeedLinks, rotateCalendarFeedAction } from "@/app/(app)/ayarlar/takvim/actions";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { SectionTitle, settingsCard, settingsColumns, settingsNote } from "./settings-header";
import { cn } from "@/lib/utils";

const when = (iso: string) => new Date(iso).toLocaleString("tr-TR", { dateStyle: "medium", timeStyle: "short" });

export function CalendarFeedManager({ status }: { status: { rotatedAt: string; lastAccessedAt: string | null } | null }) {
  const [links, setLinks] = useState<FeedLinks | null>(null);
  const { pending, run } = useAction();
  const [confirming, setConfirming] = useState<"rotate" | "delete" | null>(null);
  const exists = !!status || !!links;

  const rotate = () =>
    void run(() => rotateCalendarFeedAction(), {
      success: exists ? "Yeni bağlantı oluşturuldu; eski bağlantı artık çalışmıyor." : "Takvim bağlantısı oluşturuldu.",
      onSuccess: (l) => {
        setConfirming(null);
        setLinks(l);
      },
    });

  const remove = () =>
    void run(() => deleteCalendarFeedAction(), {
      success: "Takvim bağlantısı silindi.",
      onSuccess: () => {
        setConfirming(null);
        setLinks(null);
      },
    });

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Bağlantı kopyalandı.");
    } catch {
      toast.error("Kopyalanamadı; bağlantıyı seçip elle kopyalayın.");
    }
  };

  return (
    <div>
      <p className={settingsNote}>
        Bağlantı size özeldir ve üye olduğunuz tüm hanelerin takvimini içerir. Bağlantıyı bilen herkes bu takvimi görebilir (ürün adları,
        çocukların takma adları); paylaşmayın. Şüphelenirseniz yenileyin ya da silin.
      </p>

      <div className={settingsColumns}>
        <div>
          {links ? (
            <section aria-labelledby="yeni-baglanti">
              <SectionTitle id="yeni-baglanti">Bağlantınız</SectionTitle>
              <div className={cn(settingsCard, "space-y-4 ring-2 ring-primary/40 ring-inset")}>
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
                <p className="text-sm text-muted-foreground">
                  iPhone/Mac: &quot;Takvimde aç&quot; abone olur. Google Takvim: bilgisayarda Diğer takvimler → URL ile ekle, bağlantıyı yapıştırın. Takvim
                  uygulamaları genellikle birkaç saatte bir günceller.
                </p>
              </div>
            </section>
          ) : null}

          <section aria-labelledby="durum">
            <SectionTitle id="durum">Durum</SectionTitle>
            <div className={cn(settingsCard, "space-y-4 text-sm")}>
              {status ? (
                <p>
                  Bağlantı var · son yenileme {when(status.rotatedAt)}
                  {status.lastAccessedAt ? ` · takvim en son ${when(status.lastAccessedAt)} güncelledi` : " · henüz bir takvim uygulaması kullanmadı"}.
                </p>
              ) : links ? null : (
                <p>Henüz takvim bağlantınız yok.</p>
              )}
              <div className="grid gap-2 sm:grid-cols-2">
                <Button type="button" className="h-12" disabled={pending} onClick={() => (exists ? setConfirming("rotate") : rotate())}>
                  {exists ? <RefreshCw aria-hidden /> : <CalendarPlus aria-hidden />}
                  {exists ? "Bağlantıyı yenile" : "Bağlantı oluştur"}
                </Button>
                {exists ? (
                  <Button type="button" variant="destructive" className="h-12" disabled={pending} onClick={() => setConfirming("delete")}>
                    <Trash aria-hidden /> Bağlantıyı sil
                  </Button>
                ) : null}
              </div>
              {status && !links ? (
                <p className="text-sm text-muted-foreground">
                  Güvenlik için bağlantı yalnızca oluşturulduğunda gösterilir. Yeniden görmek için yenileyin (eski bağlantı çalışmayı bırakır).
                </p>
              ) : null}
            </div>
          </section>
        </div>
        <section aria-labelledby="icerik">
          <SectionTitle id="icerik">Takvimde neler var?</SectionTitle>
          <ul className={cn(settingsCard, "list-disc space-y-2 pl-9 text-sm text-muted-foreground lg:pl-11")}>
            <li>Ürünlerin son tarihleri ve 14 gün önceden hatırlatma</li>
            <li>Zamanı gelen kontroller (şarj, pil testi, basınç, çanta gözden geçirme)</li>
            <li>Kış ve yaz hazırlığı tarihleri (her yıl)</li>
            <li>Siparişlerin tahmini teslim tarihleri</li>
            <li>Bebek ve çocukların yaş dönümleri (ek gıda, beden kontrolü…)</li>
          </ul>
        </section>
      </div>

      <ConfirmDialog
        open={confirming === "rotate"}
        onOpenChange={(o) => !o && setConfirming(null)}
        title="Bağlantı yenilensin mi?"
        description="Eski bağlantı hemen çalışmayı bırakır; ona abone olan takvimler güncellenmez. Yeni bağlantıyla yeniden abone olmanız gerekir."
        confirmLabel="Bağlantıyı yenile"
        pending={pending}
        onConfirm={rotate}
      />
      <ConfirmDialog
        open={confirming === "delete"}
        onOpenChange={(o) => !o && setConfirming(null)}
        title="Takvim bağlantısı silinsin mi?"
        description="Abone olunan takvimler güncellenmeyi bırakır. İstediğiniz zaman yeni bir bağlantı oluşturabilirsiniz."
        confirmLabel="Bağlantıyı sil"
        destructive
        pending={pending}
        onConfirm={remove}
      />
    </div>
  );
}
