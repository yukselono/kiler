"use client";

/**
 * "Kiler'i ana ekrana ekleyin" kartı. Android/Chrome/Edge: tarayıcının yükleme penceresi ("Uygulamayı yükle").
 * iOS Safari: Paylaş → Ana Ekrana Ekle adımları. Uygulama yüklü pencerede açıksa hiç görünmez.
 *
 * Ayarlar'da ve panoda ayrı ayrı kapatılır (localStorage): panoda kapatılınca bir daha çıkmaz, öneri
 * Ayarlar'da kalır. Sunucuda ve hidrasyonda çizilmez (tarayıcı bilgisi gerekir).
 */
import { Download, EllipsisVertical, Share, SquarePlus, X } from "lucide-react";
import { toast } from "sonner";
import { LogoMark } from "@/components/app/logo";
import { Button } from "@/components/ui/button";
import { type InstallPlacement, installCardView } from "@/lib/pwa-install";
import { cn } from "@/lib/utils";
import { dismissInstallCard, promptInstall, useInstallState } from "./install-store";

export function InstallCard({ placement, className }: { placement: InstallPlacement; className?: string }) {
  const state = useInstallState();
  if (!state) return null;
  const view = installCardView({ ...state, dismissed: state.dismissed[placement] });
  if (!view) return null;
  const titleId = `yukleme-onerisi-${placement}`;

  async function install() {
    try {
      const outcome = await promptInstall();
      if (outcome === "accepted") toast.success("Kiler yükleniyor; birazdan ana ekranınızda olacak.");
    } catch {
      toast.error("Yükleme penceresi açılamadı. Tarayıcı menüsünden “Uygulamayı yükle”yi deneyin.");
    }
  }

  return (
    <section aria-labelledby={titleId} className={cn("relative rounded-2xl border bg-card p-4 shadow-xs", className)} data-testid="install-card">
      <div className="flex items-start gap-3 pr-10">
        <LogoMark className="h-10 w-auto" id={`yukleme-logo-${placement}`} />
        <div className="min-w-0 space-y-1">
          <h2 id={titleId} className="font-semibold">
            Kiler&apos;i ana ekrana ekleyin
          </h2>
          <p className="text-sm text-muted-foreground">
            Uygulama gibi tek dokunuşla açılır; tur ve kesinti modu internet olmadan da çalışır.
          </p>
        </div>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="absolute right-1.5 top-1.5 size-11"
        aria-label="Yükleme önerisini gizle"
        onClick={() => dismissInstallCard(placement)}
      >
        <X aria-hidden />
      </Button>

      {view === "prompt" ? (
        <Button type="button" className="mt-3 h-11 w-full sm:w-auto" onClick={() => void install()}>
          <Download aria-hidden /> Uygulamayı yükle
        </Button>
      ) : null}

      {view === "ios-safari" ? (
        <ol className="mt-3 space-y-2 text-sm">
          <li className="flex items-center gap-2">
            <Step n={1} />
            <span>
              Safari&apos;de <Share className="inline size-4 align-text-bottom" aria-hidden /> <strong>Paylaş</strong> düğmesine dokunun.
            </span>
          </li>
          <li className="flex items-center gap-2">
            <Step n={2} />
            <span>
              Listeden <SquarePlus className="inline size-4 align-text-bottom" aria-hidden /> <strong>Ana Ekrana Ekle</strong>’yi seçin.
            </span>
          </li>
          <li className="flex items-center gap-2">
            <Step n={3} />
            <span>
              Sağ üstteki <strong>Ekle</strong>’ye dokunun.
            </span>
          </li>
        </ol>
      ) : null}

      {view === "ios-other" ? (
        <p className="mt-3 text-sm">
          Bu sayfayı <strong>Safari</strong>’de açın; sonra <Share className="inline size-4 align-text-bottom" aria-hidden /> <strong>Paylaş</strong> →{" "}
          <strong>Ana Ekrana Ekle</strong>.
        </p>
      ) : null}

      {view === "android-firefox" ? (
        <p className="mt-3 text-sm">
          Tarayıcı menüsünü <EllipsisVertical className="inline size-4 align-text-bottom" aria-hidden /> açıp <strong>Yükle</strong> ya da{" "}
          <strong>Ana ekrana ekle</strong>’yi seçin.
        </p>
      ) : null}
    </section>
  );
}

function Step({ n }: { n: number }) {
  return (
    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-secondary-foreground" aria-hidden>
      {n}
    </span>
  );
}
