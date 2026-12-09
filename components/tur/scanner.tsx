"use client";

/**
 * Kamera önizlemesi + barkod/QR okuyucu (lib/barcode/scan.ts). Kamera açılamazsa nedenini Türkçe
 * gösterir; çağıran bileşen her zaman elle giriş seçeneğini de sunar.
 */
import { CameraOff, Flashlight, FlashlightOff, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { type ScanHit, type ScanKind, ScanError, type ScannerControls, startScanner } from "@/lib/barcode/scan";
import { cn } from "@/lib/utils";

type State = { phase: "starting" } | { phase: "running"; hasTorch: boolean } | { phase: "error"; message: string };

export function Scanner({
  kinds,
  onDetected,
  paused = false,
  className,
  hint,
  fallback = "Kodu elle girebilirsiniz.",
}: {
  kinds: ScanKind[];
  onDetected: (hit: ScanHit) => void;
  /** Duraklatılınca kamera kapatılır (ör. okunan kod aranırken) */
  paused?: boolean;
  className?: string;
  hint?: string;
  /** Kamera açılamazsa hata iletisine eklenen yönlendirme */
  fallback?: string;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<ScannerControls | null>(null);
  const onDetectedRef = useRef(onDetected);
  const fallbackRef = useRef(fallback);
  const [state, setState] = useState<State>({ phase: "starting" });
  const [torch, setTorch] = useState(false);
  const kindsKey = kinds.join(",");

  useEffect(() => {
    onDetectedRef.current = onDetected;
    fallbackRef.current = fallback;
  }, [onDetected, fallback]);

  useEffect(() => {
    if (paused) return;
    const video = videoRef.current;
    if (!video) return;
    let cancelled = false;
    // Güvenli bağlantı yoksa ya da tarayıcı desteklemiyorsa startScanner ScanError ile reddeder.
    startScanner(video, { kinds: kindsKey.split(",") as ScanKind[], onHit: (hit) => onDetectedRef.current(hit) })
      .then((controls) => {
        if (cancelled) {
          controls.stop();
          return;
        }
        controlsRef.current = controls;
        setState({ phase: "running", hasTorch: controls.hasTorch });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const reason = err instanceof ScanError ? err.message : "Kamera açılamadı.";
        setState({ phase: "error", message: `${reason} ${fallbackRef.current}` });
      });
    return () => {
      cancelled = true;
      controlsRef.current?.stop();
      controlsRef.current = null;
      // Yeniden başlatılınca (duraklatma bitince) önce "açılıyor" görünsün.
      setState({ phase: "starting" });
      setTorch(false);
    };
  }, [paused, kindsKey]);

  return (
    <div className={cn("relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-black", className)} data-testid="scanner">
      <video ref={videoRef} className="size-full object-cover" playsInline muted aria-label="Kamera önizlemesi" />
      {state.phase === "running" && !paused ? (
        <>
          <div aria-hidden className="pointer-events-none absolute inset-x-8 top-1/2 h-1/3 -translate-y-1/2 rounded-xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.25)]" />
          {hint ? <p className="absolute inset-x-0 bottom-2 text-center text-sm font-medium text-white drop-shadow">{hint}</p> : null}
          {state.hasTorch ? (
            <button
              type="button"
              onClick={() => {
                const next = !torch;
                setTorch(next);
                void controlsRef.current?.setTorch(next);
              }}
              aria-label={torch ? "Feneri kapat" : "Feneri aç"}
              className="absolute top-2 right-2 flex size-12 items-center justify-center rounded-full bg-black/50 text-white"
            >
              {torch ? <FlashlightOff className="size-5" aria-hidden /> : <Flashlight className="size-5" aria-hidden />}
            </button>
          ) : null}
        </>
      ) : null}
      {paused ? (
        <div className="absolute inset-0 flex items-center justify-center text-white/90">
          <Loader2 className="size-6 animate-spin" aria-label="Bekleyin" />
        </div>
      ) : state.phase === "starting" ? (
        <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-white/90">
          <Loader2 className="size-5 animate-spin" aria-hidden />
          Kamera açılıyor…
        </div>
      ) : null}
      {state.phase === "error" && !paused ? (
        <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-sm text-white/90">
          <CameraOff className="size-8" aria-hidden />
          {state.message}
        </div>
      ) : null}
    </div>
  );
}
