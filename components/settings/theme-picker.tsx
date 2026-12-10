"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";
import { ChoiceChips } from "@/components/app/form";

type ThemeChoice = "system" | "light" | "dark";

const OPTIONS: { value: ThemeChoice; label: React.ReactNode }[] = [
  {
    value: "system",
    label: (
      <span className="inline-flex items-center gap-2">
        <Monitor className="size-4" aria-hidden /> Sistem
      </span>
    ),
  },
  {
    value: "light",
    label: (
      <span className="inline-flex items-center gap-2">
        <Sun className="size-4" aria-hidden /> Açık
      </span>
    ),
  },
  {
    value: "dark",
    label: (
      <span className="inline-flex items-center gap-2">
        <Moon className="size-4" aria-hidden /> Koyu
      </span>
    ),
  },
];

const subscribe = () => () => {};

/** Açık / koyu tema seçimi (cihazda saklanır). "Sistem" telefonun ya da bilgisayarın ayarını izler. */
export function ThemePicker() {
  const { theme, setTheme } = useTheme();
  // Seçili tema yalnızca tarayıcıda bilinir; sunucu çıktısıyla uyuşmazlık olmasın diye ilk çizimde seçim gösterilmez.
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const value = mounted ? ((theme as ThemeChoice | undefined) ?? "system") : null;
  return (
    <ChoiceChips
      ariaLabel="Tema"
      options={OPTIONS}
      value={value}
      onChange={(v) => setTheme(v as ThemeChoice)}
      className="grid grid-cols-3 [&>button]:justify-center"
    />
  );
}
