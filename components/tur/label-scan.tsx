"use client";

/**
 * Konum QR etiketini uygulama içinden okutma (AC-TOUR-01). Etiket `${APP_URL}/q/{qrToken}` taşır;
 * belirteç cihazdaki konumlarda aranır (çevrimdışı çalışır). Bu hanede yoksa ve bağlantı varsa
 * `/q/{token}` sayfasına gidilir: sunucu kullanıcının diğer hanelerinde arar.
 */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { parseLabelToken } from "@/lib/barcode/label";
import { getOfflineDb, type OfflineLocation } from "@/lib/offline/db";
import { Scanner } from "./scanner";

export function LabelScanDrawer({
  open,
  onClose,
  onLocation,
}: {
  open: boolean;
  onClose: () => void;
  onLocation: (location: OfflineLocation) => void;
}) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handle(text: string) {
    if (busy) return;
    const token = parseLabelToken(text);
    if (!token) {
      setMessage("Bu bir Kiler konum etiketi değil.");
      return;
    }
    setBusy(true);
    try {
      const location = await getOfflineDb().locations.where("qrToken").equals(token).first();
      if (location) {
        setMessage(null);
        onLocation(location);
        return;
      }
      if (navigator.onLine) {
        onClose();
        router.push(`/q/${encodeURIComponent(token)}`);
        return;
      }
      setMessage("Etiket tanınmadı: bu hanenin konumlarında yok. Bağlantı gelince yeniden deneyin.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setMessage(null);
          onClose();
        }
      }}
    >
      <DrawerContent data-testid="label-scan-drawer">
        <DrawerHeader className="text-left">
          <DrawerTitle className="text-lg">Konum etiketini okutun</DrawerTitle>
          <DrawerDescription>Dolaba yapıştırılmış QR etiketini kameraya gösterin.</DrawerDescription>
        </DrawerHeader>
        <div className="space-y-3 overflow-y-auto px-4 pb-8">
          {open ? <Scanner
              kinds={["qr"]}
              paused={busy}
              onDetected={(hit) => void handle(hit.text)}
              hint="QR etiketini çerçeveye getirin"
              fallback="Konumu listeden de seçebilirsiniz."
            /> : null}
          {message ? (
            <p role="alert" className="rounded-xl border border-warning/50 bg-warning/10 px-3 py-2 text-sm">
              {message}
            </p>
          ) : null}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
