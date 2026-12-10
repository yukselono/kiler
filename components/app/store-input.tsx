"use client";

import { type ComponentProps, useId } from "react";
import { TextInput } from "@/components/app/form";
import { STORE_NAME_MAX, STORES } from "@/lib/i18n/tr";

/**
 * Mağaza / temin yeri alanı: serbest metin. Bilinen mağazalar ve hanenin daha önce yazdıkları öneri olarak gelir
 * (datalist); listede olmayan bir yer ("semt pazarı", "Koçtaş"…) doğrudan yazılabilir.
 */
export function StoreInput({ suggestions = [], ...props }: ComponentProps<"input"> & { suggestions?: readonly string[] }) {
  const listId = useId();
  const options = Array.from(new Set([...STORES, ...suggestions].map((s) => s.trim()).filter((s) => s && s !== "Diğer"))).sort((a, b) =>
    a.localeCompare(b, "tr"),
  );
  return (
    <>
      <TextInput list={listId} maxLength={STORE_NAME_MAX} autoComplete="off" autoCapitalize="sentences" enterKeyHint="done" {...props} />
      <datalist id={listId}>
        {options.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
    </>
  );
}
