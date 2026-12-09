"use client";

import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

export function RetryButton() {
  return (
    <Button className="h-12 w-full text-base" onClick={() => window.location.reload()}>
      <RefreshCw aria-hidden /> Yeniden dene
    </Button>
  );
}
