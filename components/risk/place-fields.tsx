"use client";

/**
 * Ülke, il ve (risk verisi varsa) ilçe seçimi. Coğrafi kodlama hizmeti kullanılmaz; kaydedilince il merkezinin koordinatı
 * hanenin `lat/lon` alanına yazılır (lib/services/household.ts). Eski serbest metin kayıtları ("Ankara / Çankaya") seçenek
 * olarak korunur; il seçilene kadar değişmez.
 */
import { PROVINCES } from "@/data/provinces.tr";
import { Field, NativeSelect } from "@/components/app/form";
import { COUNTRIES } from "@/lib/risk/countries";
import { type PlaceValue, toPlace } from "@/lib/risk/draft";
import { districtOptions, provinceName } from "@/lib/risk/plan";

const COUNTRY_OPTIONS = COUNTRIES.map((c) => ({ value: c.code, label: c.name }));
const PROVINCE_OPTIONS = [...PROVINCES].sort((a, b) => a.name.localeCompare(b.name, "tr")).map((p) => ({ value: p.name, label: p.name }));
const NAMES = new Set(PROVINCES.map((p) => p.name));

export function PlaceFields({ idPrefix, value, onChange }: { idPrefix: string; value: PlaceValue; onChange: (next: PlaceValue) => void }) {
  const home = value.country === "TR";
  const legacy = value.city && !NAMES.has(value.city) ? [{ value: value.city, label: `${value.city} (önceki kayıt)` }] : [];
  const districts = districtOptions(toPlace(value));
  const known = provinceName(toPlace(value));
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-4">
      <Field
        label="Ülke"
        htmlFor={`${idPrefix}-country`}
        className={home ? undefined : "col-span-2"}
        hint={
          home
            ? undefined
            : "Bu ülke için ilçe ve il verisi yok; genel plan hazırlanır. Uygulamadaki 112, deprem bildirimi ve hava uyarıları Türkiye içindir: bulunduğunuz ülkenin acil numarasını Aile kartı'na yazın."
        }
      >
        <NativeSelect id={`${idPrefix}-country`} value={value.country} options={COUNTRY_OPTIONS} onChange={(e) => onChange({ country: e.target.value, city: "", district: "" })} />
      </Field>
      {home ? (
        <Field label="İl" htmlFor={`${idPrefix}-city`}>
          <NativeSelect
            id={`${idPrefix}-city`}
            value={value.city}
            placeholder="İl seçin"
            options={[...legacy, ...PROVINCE_OPTIONS]}
            onChange={(e) => onChange({ ...value, city: e.target.value, district: "" })}
          />
        </Field>
      ) : null}
      {home && districts.length ? (
        <Field label="İlçe (isteğe bağlı)" htmlFor={`${idPrefix}-district`} className="col-span-2" hint="Deprem ve tsunami düzeyi ilçeye göre değişir. Açık adres gerekmez.">
          <NativeSelect
            id={`${idPrefix}-district`}
            value={value.district}
            placeholder="İlçe seçin"
            options={districts.map((d) => ({ value: d, label: d }))}
            onChange={(e) => onChange({ ...value, district: e.target.value })}
          />
        </Field>
      ) : home ? (
        <p className="text-xs text-muted-foreground in-data-settings:text-sm col-span-2">
          {known ? "Bu il için ilçe verisi henüz yok, il geneli kullanılır. " : "İl; riskleri, don, sıcak ve fırtına uyarılarını belirler. "}
          Açık adres gerekmez.
        </p>
      ) : null}
    </div>
  );
}
