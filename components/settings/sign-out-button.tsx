"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";

/**
 * Cihazdaki çevrimdışı kopya ve service worker'ın sayfa önbellekleri silinir (paylaşılan cihazda başkası görmesin).
 * Gönderilmemiş değişiklik varsa çevrimdışı depoya dokunulmaz: aynı hesapla yeniden girilince gönderilir.
 */
async function clearLocalCopy() {
  try {
    const { clearOfflineStore, getOfflineDb } = await import("@/lib/offline/db");
    const off = getOfflineDb();
    if ((await off.queue.count()) === 0) await clearOfflineStore(off);
  } catch {
    // IndexedDB yoksa (özel pencere vb.) silinecek bir şey de yoktur.
  }
  try {
    const { clearPersonalCaches } = await import("@/lib/pwa");
    await clearPersonalCaches();
  } catch {
    // Önbellek erişimi yoksa geç.
  }
}

export function SignOutButton({
  className,
  variant = "outline",
  label = "Çıkış yap",
  redirectTo = "/giris",
}: {
  className?: string;
  variant?: "outline" | "destructive" | "ghost";
  label?: string;
  /** Çıkıştan sonra gidilecek adres (ör. başka hesapla girip daveti açmak için `/giris?next=…`) */
  redirectTo?: string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function signOut() {
    setPending(true);
    try {
      const res = await authClient.signOut();
      if (res.error) throw new Error(res.error.message);
      await clearLocalCopy();
      router.replace(redirectTo);
      router.refresh();
    } catch {
      toast.error("Çıkış yapılamadı. Bağlantınızı kontrol edip tekrar deneyin.");
      setPending(false);
    }
  }

  return (
    <Button type="button" variant={variant} className={cn("h-12 w-full justify-center gap-2", className)} disabled={pending} onClick={signOut}>
      <LogOut aria-hidden />
      {pending ? "Çıkış yapılıyor…" : label}
    </Button>
  );
}
