/**
 * Kamera ile barkod / QR okuma (istemci; SPEC §10.1).
 * Yerel `BarcodeDetector` varsa ve istenen biçimleri destekliyorsa o; yoksa (ör. iOS Safari,
 * masaüstü Firefox) `@zxing/browser` `BrowserMultiFormatReader` (yalnızca gerektiğinde yüklenir).
 * Arka kamera tercih edilir. Kamera yoksa/izin verilmezse `ScanError` fırlatır: arayüz her zaman
 * elle barkod girişini de sunar.
 */

export type ScanKind = "barcode" | "qr";

export interface ScanHit {
  text: string;
  format: string;
}

export type ScanErrorReason = "insecure" | "unsupported" | "denied" | "no_camera" | "busy" | "failed";

export class ScanError extends Error {
  constructor(
    public reason: ScanErrorReason,
    message: string,
  ) {
    super(message);
    this.name = "ScanError";
  }
}

export interface ScannerControls {
  stop(): void;
  engine: "native" | "zxing";
  hasTorch: boolean;
  setTorch(on: boolean): Promise<void>;
}

interface DetectedBarcodeLike {
  rawValue: string;
  format: string;
}
interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<DetectedBarcodeLike[]>;
}
interface BarcodeDetectorCtor {
  new (opts?: { formats?: string[] }): BarcodeDetectorLike;
  getSupportedFormats?(): Promise<string[]>;
}

const NATIVE_FORMATS: Record<ScanKind, string[]> = {
  barcode: ["ean_13", "ean_8", "upc_a", "upc_e"],
  qr: ["qr_code"],
};

/** Kamera açılabilir mi (güvenli bağlam + getUserMedia)? Masaüstünde kamera olmayabilir: elle giriş. */
export function cameraSupported(): boolean {
  return typeof window !== "undefined" && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;
}

function cameraError(err: unknown): ScanError {
  const name = err instanceof Error ? err.name : "";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return new ScanError("denied", "Kamera izni verilmedi; tarayıcı ayarlarından izin verebilirsiniz.");
    case "NotFoundError":
    case "OverconstrainedError":
    case "DevicesNotFoundError":
      return new ScanError("no_camera", "Kamera bulunamadı.");
    case "NotReadableError":
    case "AbortError":
      return new ScanError("busy", "Kamera başka bir uygulama tarafından kullanılıyor.");
    default:
      return new ScanError("failed", "Kamera açılamadı.");
  }
}

async function openCamera(): Promise<MediaStream> {
  if (typeof window === "undefined" || !window.isSecureContext) {
    throw new ScanError("insecure", "Kamera yalnızca güvenli bağlantıda (https) açılabilir.");
  }
  if (!navigator.mediaDevices?.getUserMedia) throw new ScanError("unsupported", "Bu tarayıcı kamerayı desteklemiyor.");
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
    });
  } catch (err) {
    throw cameraError(err);
  }
}

async function nativeDetector(kinds: ScanKind[]): Promise<BarcodeDetectorLike | null> {
  const Ctor = (globalThis as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (!Ctor) return null;
  try {
    const supported = new Set(Ctor.getSupportedFormats ? await Ctor.getSupportedFormats() : []);
    const formats = kinds.flatMap((k) => NATIVE_FORMATS[k].filter((f) => supported.has(f)));
    // Her istenen tür için en az bir biçim desteklenmeli (ör. masaüstü Chrome'da liste boş olabilir).
    if (!kinds.every((k) => NATIVE_FORMATS[k].some((f) => supported.has(f)))) return null;
    return new Ctor({ formats });
  } catch {
    return null;
  }
}

function torchControls(stream: MediaStream) {
  const track = stream.getVideoTracks()[0];
  const caps = (track?.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { torch?: boolean };
  return {
    hasTorch: !!caps.torch,
    async setTorch(on: boolean) {
      if (!track || !caps.torch) return;
      await track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] }).catch(() => {});
    },
  };
}

function stopStream(stream: MediaStream, video: HTMLVideoElement) {
  for (const t of stream.getTracks()) t.stop();
  if (video.srcObject === stream) video.srcObject = null;
}

/**
 * Kamerayı açıp `video` öğesinde önizler ve okunan her kodu `onHit` ile bildirir (aynı kod 2 sn içinde
 * tekrar bildirilmez). Durdurmak için dönen `stop()` çağrılmalı (bileşen kaldırılırken de).
 */
export async function startScanner(
  video: HTMLVideoElement,
  opts: { kinds: ScanKind[]; onHit: (hit: ScanHit) => void },
): Promise<ScannerControls> {
  const stream = await openCamera();
  let stopped = false;
  let last = { text: "", at: 0 };
  const emit = (hit: ScanHit) => {
    if (stopped) return;
    const now = Date.now();
    if (hit.text === last.text && now - last.at < 2_000) return;
    last = { text: hit.text, at: now };
    opts.onHit(hit);
  };
  const torch = torchControls(stream);

  try {
    const detector = await nativeDetector(opts.kinds);
    if (detector) {
      video.setAttribute("playsinline", "true");
      video.muted = true;
      video.srcObject = stream;
      await video.play().catch(() => {});
      let timer: ReturnType<typeof setTimeout> | undefined;
      const tick = async () => {
        if (stopped) return;
        if (video.readyState >= 2) {
          try {
            const found = await detector.detect(video);
            const hit = found.find((c) => c.rawValue);
            if (hit) emit({ text: hit.rawValue, format: hit.format });
          } catch {
            // Tek kare okunamadı; sonraki karede yeniden dene.
          }
        }
        if (!stopped) timer = setTimeout(tick, 120);
      };
      void tick();
      return {
        engine: "native",
        ...torch,
        stop() {
          stopped = true;
          if (timer) clearTimeout(timer);
          stopStream(stream, video);
        },
      };
    }

    const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
      import("@zxing/browser"),
      import("@zxing/library"),
    ]);
    const formats: number[] = [];
    if (opts.kinds.includes("barcode")) formats.push(BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E);
    if (opts.kinds.includes("qr")) formats.push(BarcodeFormat.QR_CODE);
    const hints = new Map<number, unknown>([
      [DecodeHintType.POSSIBLE_FORMATS, formats],
      [DecodeHintType.TRY_HARDER, true],
    ]);
    const reader = new BrowserMultiFormatReader(hints as Map<never, unknown>, {
      delayBetweenScanAttempts: 120,
      delayBetweenScanSuccess: 500,
    });
    video.setAttribute("playsinline", "true");
    video.muted = true;
    const controls = await reader.decodeFromStream(stream, video, (result) => {
      if (result) emit({ text: result.getText(), format: BarcodeFormat[result.getBarcodeFormat()] ?? "unknown" });
    });
    return {
      engine: "zxing",
      ...torch,
      stop() {
        stopped = true;
        try {
          controls.stop();
        } catch {
          // zaten durmuş
        }
        stopStream(stream, video);
      },
    };
  } catch (err) {
    stopped = true;
    stopStream(stream, video);
    throw err instanceof ScanError ? err : new ScanError("failed", "Okuyucu başlatılamadı.");
  }
}
