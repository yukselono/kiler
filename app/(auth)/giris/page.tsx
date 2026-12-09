import type { Metadata } from "next";
import { Suspense } from "react";
import { isDevMailboxVisible } from "@/lib/env";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Giriş" };

export default function LoginPage() {
  return (
    <div className="space-y-6">
      <div className="space-y-2 text-center">
        <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-primary text-2xl font-bold text-primary-foreground">
          K
        </div>
        <h1 className="text-2xl font-semibold">Kiler&apos;e giriş</h1>
        <p className="text-sm text-muted-foreground">
          Acil durum stoğunu, son tüketim tarihlerini ve hazırlığı tek yerden takip edin.
        </p>
      </div>
      <Suspense>
        <LoginForm devMailbox={isDevMailboxVisible()} />
      </Suspense>
    </div>
  );
}
