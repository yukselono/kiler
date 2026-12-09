import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LogoMark } from "@/components/app/logo";
import { isDevMailboxVisible } from "@/lib/env";
import { signupMode } from "@/lib/security/otp-guard";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Giriş" };

export default function LoginPage() {
  return (
    <div className="space-y-6">
      <div className="space-y-2 text-center">
        <LogoMark animated className="mx-auto h-24 w-auto" />
        <h1 className="text-2xl font-semibold">Kiler&apos;e giriş</h1>
        <p className="text-sm text-muted-foreground">
          Acil durum stoğunu, son tüketim tarihlerini ve hazırlığı tek yerden takip edin.
        </p>
      </div>
      <Suspense>
        <LoginForm devMailbox={isDevMailboxVisible()} inviteOnly={signupMode() === "invite"} />
      </Suspense>
      <p className="text-center text-xs text-muted-foreground">
        Kişisel verilerinizin nasıl işlendiğini{" "}
        <Link href="/gizlilik" className="font-medium underline underline-offset-4">
          KVKK aydınlatma metninde
        </Link>{" "}
        okuyabilirsiniz.
      </p>
    </div>
  );
}
