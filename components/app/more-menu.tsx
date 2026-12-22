"use client";

import { Ellipsis } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

/** "⋯" menüsü: seyrek kullanılan işler. Satırlar 48 px. */
export function MoreMenu({
  label,
  testId,
  variant = "outline",
  className,
  children,
}: {
  label: string;
  testId?: string;
  variant?: "outline" | "ghost";
  className?: string;
  children: ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant={variant} className={cn("size-11", className)} aria-label={label} data-testid={testId}>
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function MoreMenuItem(props: Omit<ComponentProps<typeof DropdownMenuItem>, "className">) {
  return <DropdownMenuItem {...props} className="min-h-12 gap-3 px-3 text-base [&_svg:not([class*='size-'])]:size-5" />;
}
