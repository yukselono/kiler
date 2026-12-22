"use client";

import { LayoutDashboard, ListChecks, type LucideIcon, Package, Phone, ScanLine, Settings, Siren } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ComponentType, Suspense } from "react";
import { LogoMark } from "@/components/app/logo";
import { cn } from "@/lib/utils";

interface Tab {
  href: string;
  label: string;
  icon: LucideIcon;
}

const PANO: Tab = { href: "/pano", label: "Pano", icon: LayoutDashboard };
const ENVANTER: Tab = { href: "/envanter", label: "Envanter", icon: Package };
const TUR: Tab = { href: "/tur", label: "Tur", icon: ScanLine };
const LISTE: Tab = { href: "/liste", label: "Liste", icon: ListChecks };
const AYARLAR: Tab = { href: "/ayarlar", label: "Ayarlar", icon: Settings };

function isActive(pathname: string | null, href: string) {
  if (!pathname) return false;
  return pathname === href || pathname.startsWith(`${href}/`) || (href === "/pano" && pathname.startsWith("/plan"));
}

type NavProps = { pathname: string | null };

function BottomTab({ tab: { href, label, icon: Icon }, pathname }: { tab: Tab } & NavProps) {
  const active = isActive(pathname, href);
  return (
    <li>
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex min-h-17 flex-col items-center justify-center gap-1 text-[0.8125rem] font-medium transition-colors focus-visible:-outline-offset-2",
          active ? "text-primary" : "text-muted-foreground hover:text-foreground",
        )}
      >
        <Icon className="size-6" aria-hidden />
        {label}
      </Link>
    </li>
  );
}

/** Kesinti düğmesi düz `<a>`: çevrimdışıyken tam sayfa açılır ve service worker önbellekteki sayfayı verir (app/sw.ts). */
function BottomBar({ pathname }: NavProps) {
  return (
    <nav aria-label="Ana menü" className="kiler-main-nav no-print fixed inset-x-0 bottom-(--alt-kenar) z-40 border-t bg-card lg:hidden">
      <ul className="pb-safe mx-auto grid max-w-2xl grid-cols-[1fr_1fr_1.25fr_1fr_1fr]">
        <BottomTab tab={PANO} pathname={pathname} />
        <BottomTab tab={ENVANTER} pathname={pathname} />
        <li className="flex items-center p-1.5">
          <a
            href="/kesinti"
            aria-current={isActive(pathname, "/kesinti") ? "page" : undefined}
            className="flex min-h-14 w-full flex-col items-center justify-center gap-0.5 rounded-xl bg-emergency text-[0.8125rem] font-semibold text-white active:scale-[0.98]"
          >
            <Siren className="size-6" aria-hidden />
            Kesinti
          </a>
        </li>
        <BottomTab tab={TUR} pathname={pathname} />
        <BottomTab tab={LISTE} pathname={pathname} />
      </ul>
    </nav>
  );
}

const sideEmergency = "min-h-15 items-center gap-3 rounded-xl bg-emergency px-3.5 font-semibold text-white hover:bg-emergency/90";

function SideBar({ pathname }: NavProps) {
  return (
    <nav aria-label="Ana menü" className="no-print sticky top-0 z-40 hidden h-dvh flex-col gap-1 border-r bg-card px-4 pt-7 pb-6 lg:flex">
      <div className="flex items-center gap-3 px-3 pb-6 text-lg font-semibold">
        <LogoMark className="h-11 w-auto" id="yan-logo" />
        Kiler
      </div>
      <ul className="space-y-1">
        {[PANO, ENVANTER, TUR, LISTE, AYARLAR].map(({ href, label, icon: Icon }) => {
          const active = isActive(pathname, href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-12 items-center gap-3 rounded-lg px-3.5 font-medium transition-colors",
                  active ? "bg-secondary text-secondary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Icon className="size-5" aria-hidden />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
      <a href="/kesinti" className={cn("kiler-side-outage mt-auto flex", sideEmergency)}>
        <Siren className="size-5" aria-hidden />
        Kesinti başladı
      </a>
      <a href="tel:112" className={cn("kiler-side-112 mt-auto", sideEmergency)}>
        <Phone className="size-5" aria-hidden />
        112’yi ara
      </a>
    </nav>
  );
}

/**
 * Dinamik rotalarda (/envanter/[id], /tur/[konum]) yol yalnızca istek anında bilinir; Cache Components altında
 * `usePathname()` Suspense içinde olmalı. Önceden üretilen kabukta etkin sekme işaretsiz görünür.
 */
function WithPath({ bar: Bar }: { bar: ComponentType<NavProps> }) {
  return <Bar pathname={usePathname()} />;
}

export function BottomNav() {
  return (
    <Suspense fallback={<BottomBar pathname={null} />}>
      <WithPath bar={BottomBar} />
    </Suspense>
  );
}

export function SideNav() {
  return (
    <Suspense fallback={<SideBar pathname={null} />}>
      <WithPath bar={SideBar} />
    </Suspense>
  );
}
