import { IdCard, Printer, Siren } from "lucide-react";

/**
 * Pano kartı: büyük "Kesinti başladı" düğmesi ve aile acil durum kartı bağlantısı. Bağlantılar düz `<a>`:
 * çevrimdışıyken tam sayfa açılır ve service worker önbellekteki sayfayı verir (app/sw.ts).
 */
export function EmergencyCard({ cardFilled }: { cardFilled: boolean }) {
  return (
    <section className="space-y-3 rounded-2xl border-2 border-destructive/40 bg-card p-4" aria-labelledby="acil-durum">
      <h2 id="acil-durum" className="flex items-center gap-2 font-semibold">
        <Siren className="size-5 text-destructive" aria-hidden />
        Acil durum
      </h2>
      <a
        href="/kesinti"
        className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-destructive px-4 text-base font-semibold text-white hover:bg-destructive/90"
      >
        <Siren className="size-5" aria-hidden />
        Kesinti başladı
      </a>
      <p className="text-xs text-muted-foreground">
        Elektrik, su, doğalgaz, iletişim kesintisi ya da deprem: yapılacaklar, kişi başı günlük pay, önce tüketilecekler. İnternet olmadan da açılır.
      </p>
      <div className="grid grid-cols-2 gap-2">
        <a href="/aile-karti" className="flex min-h-12 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-medium hover:bg-muted">
          <IdCard className="size-4" aria-hidden />
          Aile kartı{cardFilled ? "" : " (boş)"}
        </a>
        <a
          href="/api/yazdir?tur=canta"
          className="flex min-h-12 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-medium hover:bg-muted"
        >
          <Printer className="size-4" aria-hidden />
          Çanta listesi
        </a>
      </div>
    </section>
  );
}
