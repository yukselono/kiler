import type { ReactNode } from "react";
import { Body, Column, Container, Head, Html, Img, Link, Preview, Row, Section, Text } from "react-email";
import type { EmailTile, EmailTone } from "@/lib/email/digest";
import { env } from "@/lib/env";
import { DISCLAIMER } from "@/lib/i18n/tr";

/** Uygulamanın açık temasıyla aynı renkler (e-posta istemcileri oklch ve değişken tanımaz). Yazılar zemininde ≥ 4,5:1. */
export const colors = {
  bg: "#f4effd",
  card: "#ffffff",
  text: "#221c3a",
  muted: "#5c5874",
  accent: "#6b4fc4",
  border: "#e5def5",
  danger: "#b01f38",
  /** Gösterge çubuğunun boş kısmı */
  track: "#e5def5",
};

/** Süre kutusu: acil olan sıcak renkte, sırası gelecek olan sakin lavanta. Bilgi yazıyla da durur, yalnızca renkle verilmez. */
export const tones: Record<EmailTone, { bg: string; text: string }> = {
  expired: { bg: "#fbdce2", text: "#8f1830" },
  now: { bg: "#ffdcc7", text: "#74300d" },
  calm: { bg: "#ece5fd", text: "#43328c" },
};

const font = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

export function EmailLayout({
  preview,
  children,
  footerLinks,
}: {
  preview: string;
  children: ReactNode;
  footerLinks?: { label: string; href: string }[];
}) {
  return (
    <Html lang="tr">
      <Head>
        {/* Koyu temada istemci renkleri kendisi çevirmesin: kontrast burada ayarlandı */}
        <meta name="color-scheme" content="light only" />
        <meta name="supported-color-schemes" content="light only" />
      </Head>
      <Preview>{preview}</Preview>
      <Body style={{ backgroundColor: colors.bg, fontFamily: font, margin: 0, padding: "24px 12px" }}>
        <Container style={{ maxWidth: 560 }}>
          <Section style={{ margin: "0 0 12px" }}>
            <Row>
              <Column style={{ width: 44, padding: "0 0 0 4px" }}>
                <Img src={`${env.appUrl}/icons/icon-192.png`} width={36} height={36} alt="" style={{ borderRadius: 9 }} />
              </Column>
              <Column>
                <Text style={{ fontSize: 17, lineHeight: "36px", fontWeight: 700, color: colors.text, margin: 0 }}>Kiler</Text>
              </Column>
            </Row>
          </Section>
          <Section style={{ backgroundColor: colors.card, borderRadius: 18, border: `1px solid ${colors.border}` }}>
            <Row>
              <Column style={{ padding: "24px 20px" }}>{children}</Column>
            </Row>
          </Section>
          <Section style={{ padding: "16px 8px 0" }}>
            {footerLinks?.length ? (
              <Text style={{ fontSize: 13, lineHeight: "20px", color: colors.muted, margin: "0 0 8px" }}>
                {footerLinks.map((l, i) => (
                  <span key={l.href}>
                    {i > 0 ? " · " : ""}
                    <Link href={l.href} style={{ color: colors.muted, textDecoration: "underline" }}>
                      {l.label}
                    </Link>
                  </span>
                ))}
              </Text>
            ) : null}
            <Text style={{ fontSize: 12, color: colors.muted, lineHeight: "18px", margin: 0 }}>{DISCLAIMER}</Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

export const textStyle = { fontSize: 15, lineHeight: "22px", color: colors.text, margin: "0 0 12px" } as const;
export const headingStyle = { fontSize: 24, lineHeight: "30px", fontWeight: 700, letterSpacing: "-0.2px", color: colors.text, margin: "0 0 8px" } as const;
export const sectionHeadingStyle = { fontSize: 18, lineHeight: "24px", fontWeight: 700, color: colors.text, margin: 0 } as const;
export const smallStyle = { fontSize: 14, lineHeight: "20px", color: colors.muted, margin: 0 } as const;
/** 44 px yükseklik: telefonda rahat dokunulur */
export const buttonStyle = {
  backgroundColor: colors.accent,
  color: "#ffffff",
  borderRadius: 12,
  padding: "13px 18px",
  fontSize: 15,
  lineHeight: "20px",
  fontWeight: 600,
  textDecoration: "none",
  display: "inline-block",
} as const;
export const secondaryButtonStyle = {
  ...buttonStyle,
  padding: "12px 17px",
  backgroundColor: "#ffffff",
  color: colors.text,
  border: `1px solid ${colors.border}`,
} as const;

/** Tek kullanımlık kod */
export function CodeBox({ code }: { code: string }) {
  return (
    <Section style={{ backgroundColor: colors.bg, borderRadius: 14, margin: "8px 0 16px" }}>
      <Row>
        <Column align="center" style={{ padding: "18px 8px" }}>
          <Text style={{ fontSize: 32, lineHeight: "40px", letterSpacing: 8, fontWeight: 700, color: colors.text, margin: 0, fontFamily: "Menlo, Consolas, monospace" }}>{code}</Text>
        </Column>
      </Row>
    </Section>
  );
}

/** Solda büyük süre kutusu, sağda içerik */
export function TileRow({ tile, first, children }: { tile: EmailTile; first?: boolean; children: ReactNode }) {
  const c = tones[tile.tone];
  const line = first ? undefined : `1px solid ${colors.border}`;
  return (
    <Row>
      <Column style={{ width: 72, padding: "12px 0", verticalAlign: "top", borderTop: line }}>
        {/* Zemin hücrede: Outlook paragraf dolgusunu saymaz */}
        <table role="presentation" width={72} cellPadding={0} cellSpacing={0} border={0} style={{ borderCollapse: "separate" }}>
          <tbody>
            <tr>
              <td align="center" style={{ width: 72, backgroundColor: c.bg, borderRadius: 12, padding: "8px 2px" }}>
                <Text style={{ color: c.text, fontSize: 13, lineHeight: "16px", textAlign: "center", margin: 0 }}>
                  <span style={{ display: "block", fontSize: tile.value.length > 3 ? 17 : 24, lineHeight: "28px", fontWeight: 700 }}>{tile.value}</span> {tile.unit}
                </Text>
              </td>
            </tr>
          </tbody>
        </table>
      </Column>
      <Column style={{ padding: "12px 0 12px 14px", verticalAlign: "top", borderTop: line }}>{children}</Column>
    </Row>
  );
}
