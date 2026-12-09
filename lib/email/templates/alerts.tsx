import { Button, Link, Section, Text } from "react-email";
import { buttonStyle, colors, EmailLayout, headingStyle, secondaryButtonStyle, textStyle } from "./layout";

export interface EmailAction {
  label: string;
  href: string;
}

export interface EmailAlertItem {
  title: string;
  message: string | null;
  severity: "critical" | "high" | "medium" | "low";
  actions: EmailAction[];
}

const severityColor = { critical: colors.danger, high: colors.accent, medium: colors.text, low: colors.muted } as const;

function AlertBlock({ item }: { item: EmailAlertItem }) {
  return (
    <Section style={{ borderLeft: `4px solid ${severityColor[item.severity]}`, padding: "4px 0 4px 12px", margin: "0 0 16px" }}>
      <Text style={{ ...textStyle, fontWeight: 700, margin: "0 0 4px" }}>{item.title}</Text>
      {item.message ? <Text style={{ ...textStyle, whiteSpace: "pre-line", color: colors.muted, fontSize: 14, margin: "0 0 8px" }}>{item.message}</Text> : null}
      {item.actions.length ? (
        <Text style={{ margin: 0 }}>
          {item.actions.map((a, i) => (
            <span key={a.href}>
              <Button href={a.href} style={i === 0 ? buttonStyle : secondaryButtonStyle}>
                {a.label}
              </Button>{" "}
            </span>
          ))}
        </Text>
      ) : null}
    </Section>
  );
}

/** Anlık uyarı e-postası (SPEC §7.4). Aynı çalıştırmadaki tüm anlık uyarılar tek e-postada. */
export function InstantAlertEmail({
  householdName,
  items,
  appUrl,
  settingsUrl,
  unsubscribeUrl,
}: {
  householdName: string;
  items: EmailAlertItem[];
  appUrl: string;
  settingsUrl: string;
  unsubscribeUrl: string;
}) {
  const preview = items.length === 1 ? items[0].title : `${items.length} yeni uyarı: ${items[0].title}`;
  return (
    <EmailLayout
      preview={preview}
      footerLinks={[
        { label: "Bildirim ayarları", href: settingsUrl },
        { label: "Abonelikten çık", href: unsubscribeUrl },
      ]}
    >
      <Text style={headingStyle}>{householdName}</Text>
      <Text style={textStyle}>Merhaba, haneniz için {items.length === 1 ? "yeni bir uyarı" : "yeni uyarılar"} var:</Text>
      {items.map((it, i) => (
        <AlertBlock key={i} item={it} />
      ))}
      <Text style={{ ...textStyle, fontSize: 13, color: colors.muted }}>
        Düğmeler tek kullanımlıktır ve 7 gün geçerlidir. <Link href={appUrl}>Uygulamada aç</Link>
      </Text>
    </EmailLayout>
  );
}

export interface DigestSection {
  title: string;
  items: EmailAlertItem[];
  more?: number;
}

/** Haftalık özet: skor (geçen haftaya göre), tarihi yaklaşanlar, kritik eksikler, kontroller, mevsim, önce bunu tüket. */
export function DigestEmail({
  householdName,
  score,
  criticalScore,
  delta,
  planName,
  sections,
  consumeFirst,
  autonomy = [],
  appUrl,
  settingsUrl,
  unsubscribeUrl,
}: {
  householdName: string;
  score: number | null;
  criticalScore: number | null;
  delta: number | null;
  planName: string | null;
  sections: DigestSection[];
  consumeFirst: string[];
  /** "Kaç gün dayanırız?" satırları (plan başına) */
  autonomy?: string[];
  appUrl: string;
  settingsUrl: string;
  unsubscribeUrl: string;
}) {
  const pct = (v: number) => `%${Math.round(v * 100)}`;
  return (
    <EmailLayout
      preview={score != null ? `Hazırlık ${pct(score)} · haftalık özet` : "Haftalık özet"}
      footerLinks={[
        { label: "Bildirim ayarları", href: settingsUrl },
        { label: "Abonelikten çık", href: unsubscribeUrl },
      ]}
    >
      <Text style={headingStyle}>Haftalık özet · {householdName}</Text>
      {score != null ? (
        <Section style={{ backgroundColor: colors.bg, borderRadius: 8, padding: "12px 16px", margin: "0 0 16px" }}>
          <Text style={{ ...textStyle, margin: 0 }}>
            <strong>Hazırlık: {pct(score)}</strong>
            {delta != null && Math.round(delta * 100) !== 0 ? ` (${delta > 0 ? "+" : "−"}${Math.abs(Math.round(delta * 100))} puan, geçen haftaya göre)` : ""}
            {criticalScore != null ? ` · Yalnızca Kritik: ${pct(criticalScore)}` : ""}
          </Text>
          {planName ? <Text style={{ ...textStyle, color: colors.muted, fontSize: 13, margin: "4px 0 0" }}>{planName}</Text> : null}
        </Section>
      ) : null}
      {autonomy.length ? (
        <Section style={{ margin: "0 0 8px" }}>
          <Text style={{ ...textStyle, fontSize: 17, fontWeight: 700, margin: "8px 0 8px" }}>Kaç gün dayanırız?</Text>
          {autonomy.map((line) => (
            <Text key={line} style={{ ...textStyle, fontSize: 14, margin: "0 0 4px" }}>
              • {line}
            </Text>
          ))}
        </Section>
      ) : null}
      {sections
        .filter((s) => s.items.length)
        .map((s) => (
          <Section key={s.title} style={{ margin: "0 0 8px" }}>
            <Text style={{ ...textStyle, fontSize: 17, fontWeight: 700, margin: "8px 0 8px" }}>{s.title}</Text>
            {s.items.map((it, i) => (
              <AlertBlock key={i} item={it} />
            ))}
            {s.more ? <Text style={{ ...textStyle, color: colors.muted, fontSize: 13 }}>ve {s.more} tane daha…</Text> : null}
          </Section>
        ))}
      {consumeFirst.length ? (
        <Section>
          <Text style={{ ...textStyle, fontSize: 17, fontWeight: 700, margin: "8px 0 8px" }}>Önce bunu tüket</Text>
          {consumeFirst.map((line) => (
            <Text key={line} style={{ ...textStyle, fontSize: 14, margin: "0 0 4px" }}>
              • {line}
            </Text>
          ))}
        </Section>
      ) : null}
      <Button href={appUrl} style={{ ...buttonStyle, marginTop: 12 }}>
        Uygulamada aç
      </Button>
    </EmailLayout>
  );
}
