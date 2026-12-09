"use client";

import { Loader2, Mail } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { safeNextPath } from "@/lib/safe-next";

export function LoginForm({ devMailbox }: { devMailbox: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNextPath(params.get("next"));
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [pending, setPending] = useState(false);

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    const { error } = await authClient.emailOtp.sendVerificationOtp({ email: email.trim(), type: "sign-in" });
    setPending(false);
    if (error) {
      toast.error(error.message ?? "Kod gönderilemedi.");
      return;
    }
    setStep("code");
    toast.success("Kod e-postanıza gönderildi.");
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    const { error } = await authClient.signIn.emailOtp({ email: email.trim(), otp: otp.trim() });
    setPending(false);
    if (error) {
      toast.error(error.message === "Invalid OTP" ? "Kod hatalı." : (error.message ?? "Giriş yapılamadı."));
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
            <Button type="submit" className="h-12 w-full text-base" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : <Mail />}
              Giriş kodu gönder
            </Button>
            <p className="text-center text-xs text-muted-foreground">
              Şifre yok: e-postanıza gelen 6 haneli kodla giriş yaparsınız. Hesabınız yoksa oluşturulur.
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
              <button type="button" className="text-muted-foreground underline" onClick={() => setStep("email")}>
                E-postayı değiştir
              </button>
              <button type="button" className="text-muted-foreground underline" onClick={sendCode} disabled={pending}>
                Kodu yeniden gönder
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
