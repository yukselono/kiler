"use client";

import { Check } from "lucide-react";
import { acceptInviteAction } from "@/app/davet/[token]/actions";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAction } from "@/components/app/use-action";

/** Daveti kabul eder ya da (zaten üyeyse) haneye geçer; başarıda sunucu /pano'ya yönlendirir. */
export function AcceptInviteButton({
  token,
  label = "Daveti kabul et",
  className,
}: {
  token: string;
  label?: string;
  className?: string;
}) {
  const { pending, run } = useAction();
  return (
    <Button
      type="button"
      className={cn("h-12 w-full gap-2 text-base", className)}
      disabled={pending}
      aria-busy={pending}
      onClick={() => run(() => acceptInviteAction(token))}
    >
      <Check aria-hidden />
      {pending ? "Katılıyorsunuz…" : label}
    </Button>
  );
}
