"use client";

/**
 * İl seçici (81 il, statik liste): hava tahmini için hanenin yaklaşık konumu. Coğrafi kodlama hizmeti kullanılmaz;
 * kaydedilince il merkezinin koordinatı hanenin `lat/lon` alanına yazılır (lib/services/settings.ts).
 * Eski serbest metin kayıtları ("Ankara / Çankaya") seçenek olarak korunur; il seçilene kadar değişmez.
 */
import { PROVINCES } from "@/data/provinces.tr";
import { Field, NativeSelect } from "@/components/app/form";

const OPTIONS = [...PROVINCES]
  .sort((a, b) => a.name.localeCompare(b.name, "tr"))
  .map((p) => ({ value: p.name, label: p.name }));
const NAMES = new Set(PROVINCES.map((p) => p.name));

export function ProvinceSelect({ id, value, onChange }: { id: string; value: string; onChange: (city: string) => void }) {
  const legacy = value && !NAMES.has(value) ? [{ value, label: `${value} (önceki kayıt)` }] : [];
  return (
    <Field
      label="İl (isteğe bağlı)"
      htmlFor={id}
      hint="Don, aşırı sıcak ve fırtına uyarıları için yalnızca il merkezinin yaklaşık konumu kullanılır; açık adres gerekmez."
    >
      <NativeSelect id={id} value={value} placeholder="İl seçin" options={[...legacy, ...OPTIONS]} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}
