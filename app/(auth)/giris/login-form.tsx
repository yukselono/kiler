"use client";

import { KeyRound, Loader2, Mail } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { thrownActionMessage } from "@/lib/actions/outcome";
import { authClient } from "@/lib/auth-client";
import { safeNextPath } from "@/lib/safe-next";
import { claimSignupCodeAction } from "./actions";

/** Aynı adrese yeni kod için bekleme süresi (sunucudaki sınırla aynı: lib/security/otp-guard.ts). */
const RESEND_WAIT_S = 60;

/** Better Auth hatasını Türkçe mesaja çevirir (429: IP başına istek sınırı). */
function authErrorMessage(error: { status?: number; message?: string }, fallback: string) {
  if (error.status === 429) return "Çok fazla deneme yapıldı. Birkaç dakika sonra tekrar deneyin.";
  if (error.message === "Invalid OTP") return "Kod hatalı.";
  return error.message ?? fallback;
}

export function LoginForm({ devMailbox, inviteOnly = false }: { devMailbox: boolean; inviteOnly?: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNextPath(params.get("next"));
  const [email, setEmail] = useState("");
  // Davet bağlantısı (?kod=…) kodu doldurur; davetle kayıt modunda alan isteğe bağlıdır (hesabı olan kod girmez).
  const [inviteCode, setInviteCode] = useState(() => params.get("kod") ?? "");
  const [showCode, setShowCode] = useState(() => !!params.get("kod"));
  const [otp, setOtp] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [pending, setPending] = useState(false);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    if (inviteOnly && inviteCode.trim()) {
      const claim = await claimSignupCodeAction(inviteCode.trim(), email.trim()).catch(() => ({
        ok: false as const,
        error: thrownActionMessage(null, navigator.onLine),
      }));
      if (!claim.ok) {
        setPending(false);
        toast.error(claim.error);
        return;
      }
    }
    // Ağ hatasında istek fırlatabilir: bekleme durumu her koşulda kalkar.
    const { error } = await authClient.emailOtp
      .sendVerificationOtp({ email: email.trim(), type: "sign-in" })
      .catch(() => ({ error: { message: thrownActionMessage(null, navigator.onLine) } }))
      .finally(() => setPending(false));
    if (error) {
      toast.error(authErrorMessage(error, "Kod gönderilemedi."));
      return;
    }
    setWait(RESEND_WAIT_S);
    setStep("code");
    toast.success("Kod e-postanıza gönderildi.");
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    const { error } = await authClient.signIn
      .emailOtp({ email: email.trim(), otp: otp.trim() })
      .catch(() => ({ error: { message: thrownActionMessage(null, navigator.onLine) } }))
      .finally(() => setPending(false));
    if (error) {
      toast.error(authErrorMessage(error, "Giriş yapılamadı."));
      return;
    }
    router.replace(next);
    router.refresh();
  }

  return (
    <Card>
      <CardContent className="pt-6">
        {step === "email" ? (
          <form onSubmit={sendCode} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">E-posta</Label>
              <Input
                id="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                required
                placeholder="ornek@eposta.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="h-12 text-base"
              />
            </div>
            {inviteOnly && showCode ? (
              <div className="space-y-2">
                <Label htmlFor="invite-code">Davet kodu</Label>
                <Input
                  id="invite-code"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  maxLength={20}
                  placeholder="ABCD-EFGH-JKMN"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  className="h-12 font-mono text-base tracking-wider"
                  data-testid="invite-code-input"
                />
                <p className="text-xs text-muted-foreground">Yalnızca yeni hesap açarken gerekir. Hesabınız varsa boş bırakın.</p>
              </div>
            ) : null}
            <Button type="submit" className="h-12 w-full text-base" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : <Mail />}
              Giriş kodu gönder
            </Button>
            {inviteOnly && !showCode ? (
              <button
                type="button"
                onClick={() => setShowCode(true)}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 text-sm font-medium text-primary underline-offset-4 hover:underline"
              >
                <KeyRound className="size-4" aria-hidden />
                Davet kodum var
              </button>
            ) : null}
            <p className="text-center text-xs text-muted-foreground">
              {inviteOnly
                ? "Şifre yok: e-postanıza gelen 6 haneli kodla giriş yaparsınız. Kiler şu an yalnızca davetle kullanılabiliyor: yeni hesap için davet kodu ya da bir hane sahibinden davet gerekir."
                : "Şifre yok: e-postanıza gelen 6 haneli kodla giriş yaparsınız. Hesabınız yoksa oluşturulur."}
            </p>
          </form>
        ) : (
          <form onSubmit={verify} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="otp">{email} adresine gelen kod</Label>
              <Input
                id="otp"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={6}
                required
                autoFocus
                placeholder="••••••"
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                className="h-14 text-center font-mono text-2xl tracking-[0.5em]"
              />
            </div>
            <Button type="submit" className="h-12 w-full text-base" disabled={pending || otp.length < 6}>
              {pending ? <Loader2 className="animate-spin" /> : null}
              Giriş yap
            </Button>
            <div className="flex justify-between text-sm">
              <button type="button" className="inline-flex min-h-11 items-center text-muted-foreground underline" onClick={() => setStep("email")}>
                E-postayı değiştir
              </button>
              <button
                type="button"
                className="inline-flex min-h-11 items-center text-right text-muted-foreground underline disabled:no-underline disabled:opacity-70"
                onClick={sendCode}
                disabled={pending || wait > 0}
              >
                {wait > 0 ? `Kodu yeniden gönder (${wait} sn)` : "Kodu yeniden gönder"}
              </button>
            </div>
          </form>
        )}
        {devMailbox ? (
          <p className="mt-4 rounded-lg bg-muted p-3 text-xs text-muted-foreground">
            Geliştirme modu: e-posta gönderilmez. Kodu sunucu konsolunda ya da{" "}
            <Link href="/dev/posta" target="_blank" className="underline">
              geliştirici posta kutusunda
            </Link>{" "}
            görebilirsiniz.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
