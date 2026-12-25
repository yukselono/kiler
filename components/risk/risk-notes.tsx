/** Seçilen risklerde kal ya da çık kararı, uyarı süresi, gereksiz ürünler ve düzeyin kaynağı (SPEC §5.23). */
import { type ResolvedRisk, riskSourceLabel } from "@/lib/risk/plan";
import { riskLevelLabel, RISKS } from "@/lib/risk/risks";

const SOURCES = [
  { label: "AFAD tehlike haritası", href: "https://tdth.afad.gov.tr" },
  { label: "Ankara ilçe değerleri", href: "https://insapedia.com/ankara-deprem-riski/" },
  { label: "İstanbul ilçe değerleri", href: "https://insapedia.com/istanbul-deprem-riski/" },
  { label: "Hatay ilçe değerleri", href: "https://insapedia.com/hatay-deprem-riski/" },
  { label: "AFAD 2019 olay istatistikleri", href: "https://afad.gov.tr/kurumlar/afad.gov.tr/e_Kutuphane/Kurumsal-Raporlar/2019yilidogakaynakliolayistatistikleri.pdf" },
];

export function RiskNotes({ risks }: { risks: readonly ResolvedRisk[] }) {
  return (
    <div className="space-y-5">
      {risks.length ? (
        <ul className="divide-y">
          {risks.map((r) => {
            const m = RISKS[r.key];
            return (
              <li key={r.key} className="space-y-1 py-3 first:pt-0">
                <h3 className="font-medium">
                  {m.label} <span className="font-normal text-muted-foreground">· {riskLevelLabel[r.level]}, {riskSourceLabel[r.source]}</span>
                </h3>
                <p>{m.action}</p>
                <p className="text-sm text-muted-foreground">Uyarı süresi: {m.warning}.</p>
                <p className="text-sm text-muted-foreground">Almanız gerekmez: {m.skip}.</p>
              </li>
            );
          })}
        </ul>
      ) : (
        <p>Risk seçilmedi; 72 saatlik temel hazırlık gösteriliyor.</p>
      )}
      <p className="text-sm text-muted-foreground">
        Düzeyler yaklaşıktır; mahalle, zemin ve bina riskini göstermez. Günler ve ürünler genel tavsiyelere dayanan varsayımlardır. Kaynaklar:{" "}
        {SOURCES.map((s, i) => (
          <span key={s.href}>
            {i ? ", " : null}
            <a href={s.href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
              {s.label}
            </a>
          </span>
        ))}
        .
      </p>
    </div>
  );
}
