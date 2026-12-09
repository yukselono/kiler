"use client";

import { LayoutDashboard, ListChecks, Package, ScanLine, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { cn } from "@/lib/utils";

const tabs = [
  { href: "/pano", label: "Pano", icon: LayoutDashboard },
  { href: "/envanter", label: "Envanter", icon: Package },
  { href: "/tur", label: "Tur", icon: ScanLine },
  { href: "/liste", label: "Liste", icon: ListChecks },
  { href: "/ayarlar", label: "Ayarlar", icon: Settings },
] as const;

function isActive(pathname: string | null, href: string) {
  if (!pathname) return false;
  return pathname === href || pathname.startsWith(`${href}/`) || (href === "/pano" && pathname.startsWith("/plan"));
}

function NavBar({ pathname }: { pathname: string | null }) {
  return (
    <nav
      aria-label="Ana menü"
      className="no-print fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80"
    >
      <ul className="pb-safe mx-auto grid max-w-2xl grid-cols-5">
        {tabs.map(({ href, label, icon: Icon }) => {
          const active = isActive(pathname, href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "group flex min-h-16 flex-col items-center justify-center gap-0.5 text-xs font-medium transition-colors",
                  active ? "text-primary" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span
                  className={cn(
                    "flex h-8 w-14 items-center justify-center rounded-full transition-all duration-300",
                    active ? "bg-primary/15 scale-105" : "group-hover:bg-muted",
                  )}
                >
                  <Icon className="size-6" aria-hidden />
                </span>
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function CurrentNavBar() {
  return <NavBar pathname={usePathname()} />;
}

/**
 * Alt menü. Dinamik rotalarda (/envanter/[id], /tur/[konum]) yol yalnızca istek anında bilinir; Cache Components
 * altında `usePathname()` Suspense içinde olmalı. Önceden üretilen kabukta etkin sekme işaretsiz görünür.
 */
export function BottomNav() {
  return (
    <Suspense fallback={<NavBar pathname={null} />}>
      <CurrentNavBar />
    </Suspense>
  );
}
