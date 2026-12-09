"use client";

/** Başka hanedeki etiketi açarken etkin haneyi değiştiren form (yüklenince kendiliğinden gönderilir). */
import { Loader2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import { openLabel } from "./actions";

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 font-semibold text-primary-foreground disabled:opacity-70"
    >
      {pending ? <Loader2 className="size-5 animate-spin" aria-hidden /> : null}
      Devam et
    </button>
  );
}

export function SwitchHousehold({ token, householdName, locationName }: { token: string; householdName: string; locationName: string }) {
  const form = useRef<HTMLFormElement>(null);
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    form.current?.requestSubmit();
  }, []);
  return (
    <form ref={form} action={openLabel} className="space-y-4">
      <input type="hidden" name="token" value={token} />
      <p className="text-sm text-muted-foreground">
        Bu etiket <strong className="text-foreground">{householdName}</strong> hanesindeki <strong className="text-foreground">{locationName}</strong>{" "}
        konumuna ait. Etkin hane değiştiriliyor…
      </p>
      <Submit />
    </form>
  );
}
