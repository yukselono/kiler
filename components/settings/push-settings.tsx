"use client";

/**
 * "Bu cihaza anlık bildirim gönder": izin ister, service worker kaydı üzerinden Web Push aboneliği açar
 * (`applicationServerKey` = sunucunun VAPID genel anahtarı) ve sunucuya kaydeder; kapatınca aboneliği siler.
 *
 * - iPhone/iPad'de push yalnızca ana ekrana eklenmiş uygulamada çalışır (Safari sekmesinde değil): ipucu gösterilir.
 * - Service worker yalnızca üretim derlemesinde kayıtlıdır; geliştirmede bu bölüm açıklama gösterir.
 * - Sunucuda VAPID anahtarları yoksa anahtar kapalıdır ve nedeni yazılır.
 */
import { BellRing, Info, Loader2, Send, Smartphone } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { toast } from "sonner";
import { removePushSubscriptionAction, savePushSubscriptionAction, sendTestPushAction } from "@/app/(app)/ayarlar/bildirimler/actions";
import { SwitchRow } from "@/components/app/form";
import { Button } from "@/components/ui/button";
import { SectionTitle, settingsCard } from "./settings-header";
import { cn } from "@/lib/utils";

type Support =
  | { kind: "checking" }
  | { kind: "ios-browser" }
  | { kind: "unsupported" }
  | { kind: "no-worker" }
  | { kind: "denied" }
  | { kind: "ready"; endpoint: string | null };

function urlBase64ToBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function sameKey(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a) return false;
  const x = new Uint8Array(a);
  return x.length === b.length && x.every((v, i) => v === b[i]);
}

function isIos(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isStandalone(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** Kayıtlı service worker; yoksa (geliştirme) birkaç saniye sonra null. */
async function workerRegistration(timeoutMs = 4000): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  const existing = await navigator.serviceWorker.getRegistration();
  if (existing?.active) return existing;
  return Promise.race([navigator.serviceWorker.ready, new Promise<null>((r) => setTimeout(() => r(null), timeoutMs))]);
}

export function PushSettings({ householdId, publicKey, devices: initialDevices }: { householdId: string; publicKey: string | null; devices: number }) {
  const [support, setSupport] = useState<Support>({ kind: "checking" });
  const [devices, setDevices] = useState(initialDevices);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let next: Support;
      if (isIos() && !isStandalone()) next = { kind: "ios-browser" };
      else if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) next = { kind: "unsupported" };
      else if (Notification.permission === "denied") next = { kind: "denied" };
      else {
        const reg = await workerRegistration();
        if (!reg) next = { kind: "no-worker" };
        else {
          const sub = await reg.pushManager.getSubscription().catch(() => null);
          next = { kind: "ready", endpoint: sub?.endpoint ?? null };
        }
      }
      if (!cancelled) setSupport(next);
    })().catch(() => {
      if (!cancelled) setSupport({ kind: "unsupported" });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function enable() {
    if (!publicKey) return;
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      if (permission === "denied") setSupport({ kind: "denied" });
      toast.error("Bildirim izni verilmedi.");
      return;
    }
    const reg = await workerRegistration();
    if (!reg) {
      setSupport({ kind: "no-worker" });
      return;
    }
    const key = urlBase64ToBytes(publicKey);
    let sub = await reg.pushManager.getSubscription();
    // Sunucunun anahtarı değiştiyse eski abonelik çalışmaz: yenisi açılır.
    if (sub && !sameKey(sub.options.applicationServerKey, key)) {
      await sub.unsubscribe().catch(() => false);
      sub = null;
    }
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    const json = sub.toJSON();
    const res = await savePushSubscriptionAction(householdId, {
      endpoint: sub.endpoint,
      keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" },
    });
    if (!res.ok) {
      await sub.unsubscribe().catch(() => false);
      toast.error(res.error);
      return;
    }
    setDevices(res.data.devices);
    setSupport({ kind: "ready", endpoint: sub.endpoint });
    toast.success("Bu cihaz anlık bildirim alacak.");
  }

  async function disable(endpoint: string) {
    const reg = await workerRegistration();
    const sub = await reg?.pushManager.getSubscription();
    await sub?.unsubscribe().catch(() => false);
    const res = await removePushSubscriptionAction(endpoint);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    setDevices(res.data.devices);
    setSupport({ kind: "ready", endpoint: null });
    toast.success("Bu cihaza anlık bildirim gönderilmeyecek.");
  }

  async function guarded(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch {
      toast.error("İşlem tamamlanamadı. Bağlantınızı kontrol edip tekrar deneyin.");
    } finally {
      setBusy(false);
    }
  }

  const endpoint = support.kind === "ready" ? support.endpoint : null;
  const configured = !!publicKey;

  return (
    <section aria-labelledby="push-title">
      <SectionTitle id="push-title">Anlık bildirim (bu cihaz)</SectionTitle>
      <div className={cn(settingsCard, "space-y-4")}>

        {!configured ? (
          <Notice icon={<Info className="size-4" aria-hidden />}>Anlık bildirimler bu sunucuda henüz yapılandırılmadı; uyarılar yalnızca e-postayla gelir.</Notice>
        ) : null}

        {support.kind === "ios-browser" ? (
          <Notice icon={<Smartphone className="size-4" aria-hidden />}>
            iPhone ve iPad&apos;de anlık bildirimler yalnızca Kiler ana ekrana eklendiğinde çalışır: Safari&apos;de Paylaş → &quot;Ana Ekrana Ekle&quot;
            seçin, sonra Kiler&apos;i ana ekrandaki simgeden açıp bu sayfaya dönün (iOS 16.4 ve sonrası).
          </Notice>
        ) : support.kind === "unsupported" ? (
          <Notice icon={<Info className="size-4" aria-hidden />}>Bu tarayıcı anlık bildirimleri desteklemiyor.</Notice>
        ) : support.kind === "no-worker" ? (
          <Notice icon={<Info className="size-4" aria-hidden />}>
            Service worker etkin değil (yalnızca yayındaki sürümde çalışır). Sayfayı yenileyip tekrar deneyin.
          </Notice>
        ) : support.kind === "denied" ? (
          <Notice icon={<Info className="size-4" aria-hidden />}>
            Bu site için bildirim izni engellenmiş. Tarayıcının site ayarlarından bildirimlere izin verip sayfayı yenileyin.
          </Notice>
        ) : null}

        <SwitchRow
          label={
            <span className="inline-flex items-center gap-2">
              {busy || support.kind === "checking" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <BellRing className="size-4" aria-hidden />}
              Bu cihaza anlık bildirim gönder
            </span>
          }
          description="Kritik uyarılar (tarihi geçen ürün, kritik eksik, don ve fırtına uyarısı) e-postaya ek olarak bu cihazda bildirim olarak görünür. Sessiz saatlere uyulur."
          checked={!!endpoint}
          disabled={!configured || busy || support.kind !== "ready"}
          onCheckedChange={(on) => void guarded(() => (on ? enable() : disable(endpoint!)))}
        />

        {endpoint ? (
          <Button
            type="button"
            variant="outline"
            className="h-12 w-full"
            disabled={busy}
            onClick={() =>
              void guarded(async () => {
                const res = await sendTestPushAction(endpoint);
                if (res.ok) toast.success("Deneme bildirimi gönderildi.");
                else toast.error(res.error);
              })
            }
          >
            <Send aria-hidden /> Deneme bildirimi gönder
          </Button>
        ) : null}

        <p className="text-sm text-muted-foreground">
          {devices > 0 ? `Hesabınızda anlık bildirim alan ${devices} cihaz kayıtlı. ` : ""}
          Bildirim içeriği şifreli olarak tarayıcınızın bildirim hizmeti (Google, Apple, Mozilla ya da Microsoft) üzerinden iletilir.
        </p>
      </div>
    </section>
  );
}

function Notice({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-xl bg-muted p-3 text-sm">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span>{children}</span>
    </p>
  );
}
